#!/usr/bin/env node
/**
 * Migração de mídia — V7.1 (NÃO DESTRUTIVA)
 * =========================================
 *
 * Copia as mídias referenciadas em `imovel_midias` (URLs remotas, ex.: Vercel Blob)
 * para o storage local persistente (MEDIA_ROOT) e, somente com confirmação
 * explícita, atualiza as referências no banco.
 *
 * Fluxo: LOCALIZAR → COPIAR → VERIFICAR (hash) → COMPARAR → CONFIRMAR → ATUALIZAR
 *
 * Garantias:
 *   - a origem NUNCA é apagada;
 *   - o banco só é alterado com --confirm;
 *   - cada arquivo é validado por SHA-256 (origem x destino);
 *   - falha em um item não interrompe os demais, e nada é atualizado para itens com erro.
 *
 * Uso:
 *   node scripts/migrate-media.js                 # simulação (dry-run), nada é alterado
 *   node scripts/migrate-media.js --confirm       # copia e atualiza o banco
 *   node scripts/migrate-media.js --limit=50      # processa em lotes
 */
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const args = process.argv.slice(2);
const CONFIRM = args.includes('--confirm');
const limitArg = args.find(a => a.startsWith('--limit='));
const LIMIT = limitArg ? Math.max(1, Number(limitArg.split('=')[1]) || 0) : 0;

// Força o provedor local: o destino da migração é sempre o disco persistente.
process.env.STORAGE_PROVIDER = 'local';

const db = require('../db-adapter');
const midiaStorage = require('../storage');

const all = (sql, params = []) => new Promise((resolve, reject) =>
  db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || []))));
const run = (sql, params = []) => new Promise((resolve, reject) =>
  db.run(sql, params, function (err) { return err ? reject(err) : resolve(this); }));

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function pastaDaMidia(tipo) {
  return String(tipo) === 'video' ? 'videos' : 'imagens';
}

function nomeDaUrl(url) {
  try {
    const nome = path.posix.basename(new URL(url).pathname);
    return decodeURIComponent(nome) || 'arquivo';
  } catch (_) {
    return 'arquivo';
  }
}

async function baixar(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  if (!buffer.length) throw new Error('resposta vazia');
  return { buffer, contentType: res.headers.get('content-type') || 'application/octet-stream' };
}

async function main() {
  console.log('\n=== MIGRAÇÃO DE MÍDIA — V7.1 ===');
  console.log(`Modo................: ${CONFIRM ? 'EXECUÇÃO (--confirm)' : 'SIMULAÇÃO (dry-run)'}`);
  console.log(`Banco...............: ${db.mode === 'postgres' ? 'PostgreSQL/Neon' : 'SQLite local'}`);
  console.log(`Destino (MEDIA_ROOT): ${midiaStorage.mediaRoot}`);
  if (db.ready) await db.ready;

  const total = await all('SELECT COUNT(*) AS valor FROM imovel_midias');
  console.log(`Mídias no banco.....: ${Number(total[0]?.valor || 0)}`);

  let pendentes = (await all(
    "SELECT id, imovel_id, tipo, arquivo, url_externa FROM imovel_midias ORDER BY id ASC"
  )).filter(m => /^https?:\/\//i.test(String(m.arquivo || '')));

  if (LIMIT) pendentes = pendentes.slice(0, LIMIT);

  console.log(`Mídias remotas......: ${pendentes.length}`);
  if (!pendentes.length) {
    console.log('\nNada a migrar. Todas as mídias já apontam para o storage local.\n');
    return finalizar(0);
  }

  midiaStorage.garantirDiretorios();

  let copiadas = 0;
  let atualizadas = 0;
  let falhas = 0;

  for (const midia of pendentes) {
    const origem = String(midia.arquivo);
    const pasta = pastaDaMidia(midia.tipo);
    const rotulo = `#${midia.id} (imóvel ${midia.imovel_id}, ${midia.tipo})`;

    if (!CONFIRM) {
      console.log(`[dry-run] ${rotulo} → ${pasta}/  origem: ${origem}`);
      continue;
    }

    try {
      const { buffer, contentType } = await baixar(origem);
      const hashOrigem = sha256(buffer);

      const nome = midiaStorage.safeFilename(nomeDaUrl(origem), contentType);
      const destinoDir = path.join(midiaStorage.mediaRoot, pasta);
      await fs.promises.mkdir(destinoDir, { recursive: true });
      const destinoAbs = path.join(destinoDir, nome);
      await fs.promises.writeFile(destinoAbs, buffer);

      const hashDestino = sha256(await fs.promises.readFile(destinoAbs));
      if (hashOrigem !== hashDestino) {
        await fs.promises.unlink(destinoAbs).catch(() => {});
        throw new Error('checksum divergente — cópia descartada');
      }
      copiadas++;

      const novoCaminho = `${midiaStorage.publicBasePath}/${pasta}/${nome}`;
      // A URL original é preservada em url_externa (fallback e rollback).
      const urlPreservada = String(midia.url_externa || '') || origem;
      await run('UPDATE imovel_midias SET arquivo = ?, url_externa = ? WHERE id = ?', [novoCaminho, urlPreservada, midia.id]);
      atualizadas++;
      console.log(`[ok] ${rotulo} → ${novoCaminho}  (sha256 ${hashDestino.slice(0, 12)}…)`);
    } catch (err) {
      falhas++;
      console.error(`[falha] ${rotulo}: ${err.message}. Banco NÃO alterado para este item.`);
    }
  }

  console.log('\n--- RESUMO ---');
  console.log(`Arquivos copiados e verificados: ${copiadas}`);
  console.log(`Registros atualizados..........: ${atualizadas}`);
  console.log(`Falhas.........................: ${falhas}`);
  console.log('Origem preservada: nenhum arquivo remoto foi apagado.');
  if (!CONFIRM) console.log('\nSimulação concluída. Rode novamente com --confirm para executar.');
  console.log('');
  return finalizar(falhas ? 1 : 0);
}

function finalizar(code) {
  try { db.close && db.close(() => process.exit(code)); } catch (_) { process.exit(code); }
  setTimeout(() => process.exit(code), 1500);
}

main().catch(err => {
  console.error('\nMigração interrompida:', err.message);
  finalizar(1);
});
