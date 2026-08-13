/**
 * Camada de abstração de armazenamento de mídia — V7.1
 * =====================================================
 *
 * Objetivo: eliminar chamadas diretas ao Vercel Blob espalhadas pelo servidor e
 * permitir que a aplicação rode em qualquer host (Hostinger Cloud, VPS, Vercel)
 * apenas trocando variáveis de ambiente.
 *
 * Provedores:
 *   local  → filesystem persistente (padrão fora da Vercel). Caminho configurável
 *            via MEDIA_ROOT; URLs públicas servidas em /uploads/...
 *   blob   → Vercel Blob (legado/opcional). Só é carregado quando selecionado,
 *            portanto o pacote @vercel/blob é uma dependência OPCIONAL.
 *
 * Compatibilidade: URLs antigas (https://...blob.vercel-storage.com/...) continuam
 * sendo aceitas, exibidas e NUNCA são apagadas por troca de provedor.
 *
 * API pública:
 *   provider, mediaRoot, isLocal, publicBasePath
 *   multerStorage(folder)      → storage engine do multer para o provedor ativo
 *   uploadFile(file, folder)   → URL/caminho público
 *   uploadBuffer(buffer, filename, contentType, folder) → URL/caminho público
 *   deleteFile(asset)          → remove somente ativos gerenciados
 *   getPublicUrl(asset, base)  → URL absoluta quando possível
 *   fileExists(asset)          → boolean
 *   describe()                 → diagnóstico sem segredos
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const PUBLIC_BASE_PATH = '/uploads';

// Extensões executáveis/perigosas: bloqueadas independentemente do MIME informado.
const EXTENSOES_BLOQUEADAS = new Set([
  '.php', '.php3', '.php4', '.php5', '.phtml', '.js', '.mjs', '.cjs', '.exe',
  '.sh', '.bash', '.zsh', '.cgi', '.bat', '.cmd', '.ps1', '.psm1', '.vbs',
  '.jar', '.war', '.py', '.pl', '.rb', '.asp', '.aspx', '.jsp', '.dll', '.so',
  '.com', '.scr', '.msi', '.app', '.htaccess', '.htpasswd', '.svg', '.html', '.htm'
]);

const EXTENSOES_POR_MIME = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'image/gif': ['.gif'],
  'video/mp4': ['.mp4'],
  'video/webm': ['.webm'],
  'video/ogg': ['.ogv', '.ogg'],
  'video/quicktime': ['.mov']
};

const PASTAS_PERMITIDAS = new Set(['imagens', 'videos']);

function resolveProvider() {
  const configurado = String(process.env.STORAGE_PROVIDER || '').trim().toLowerCase();
  if (configurado === 'local' || configurado === 'blob') return configurado;
  // Padrão retrocompatível: na Vercel (filesystem efêmero) ou com token do Blob
  // configurado, mantém o Blob. Em qualquer outro host, disco persistente.
  if (process.env.VERCEL || process.env.BLOB_READ_WRITE_TOKEN) return 'blob';
  return 'local';
}

const provider = resolveProvider();
const isLocal = provider === 'local';

// MEDIA_ROOT permite apontar para um volume/disco persistente da Hostinger.
// Padrão: <projeto>/public/uploads (servido diretamente pelo Express).
const mediaRoot = path.resolve(
  String(process.env.MEDIA_ROOT || '').trim() || path.join(PROJECT_ROOT, 'public', 'uploads')
);

let blobSdk = null;
function getBlob() {
  if (blobSdk) return blobSdk;
  try {
    blobSdk = require('@vercel/blob');
  } catch (err) {
    throw new Error(
      'STORAGE_PROVIDER=blob exige o pacote @vercel/blob instalado. ' +
      'Use STORAGE_PROVIDER=local para armazenamento em disco persistente.'
    );
  }
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.VERCEL) {
    throw new Error('BLOB_READ_WRITE_TOKEN não configurado para armazenamento de mídia.');
  }
  return blobSdk;
}

function pastaSegura(folder) {
  const nome = String(folder || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  if (!PASTAS_PERMITIDAS.has(nome)) {
    throw new Error('Pasta de mídia inválida.');
  }
  return nome;
}

/**
 * Gera um nome de arquivo seguro. Nunca confia no nome enviado pelo usuário:
 * remove diretórios (../, ..\, caminhos absolutos), normaliza caracteres e
 * prefixa timestamp + sufixo aleatório para evitar colisão e sobrescrita.
 */
function safeFilename(originalname, mimetype) {
  const bruto = String(originalname || '').replace(/\\/g, '/');
  const apenasNome = path.posix.basename(bruto);
  const extBruta = path.extname(apenasNome).toLowerCase();
  const permitidas = EXTENSOES_POR_MIME[String(mimetype || '').toLowerCase()] || null;

  let ext = extBruta;
  if (EXTENSOES_BLOQUEADAS.has(ext) || !/^\.[a-z0-9]{2,5}$/.test(ext)) ext = '';
  if (permitidas && !permitidas.includes(ext)) ext = permitidas[0];
  if (!ext) ext = '.bin';

  const base = path.basename(apenasNome, extBruta)
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^[._-]+/, '')
    .slice(0, 60) || 'arquivo';

  return `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${base}${ext}`;
}

/** Validação de upload: MIME permitido + extensão não executável. */
function validarUpload(file, tiposPermitidos) {
  const mime = String(file?.mimetype || '').toLowerCase();
  if (!tiposPermitidos.includes(mime)) {
    return 'Formato de arquivo não permitido.';
  }
  const ext = path.extname(path.posix.basename(String(file?.originalname || '').replace(/\\/g, '/'))).toLowerCase();
  if (ext && EXTENSOES_BLOQUEADAS.has(ext)) {
    return 'Extensão de arquivo não permitida por segurança.';
  }
  return null;
}

/**
 * Validação de conteúdo real (magic bytes). Complementa — nunca substitui — a
 * checagem de MIME/extensão: um .jpg com corpo de HTML/PHP é recusado aqui.
 * Sem dependências novas: apenas leitura dos primeiros bytes.
 */
const ASSINATURAS = {
  'image/jpeg': buf => buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  'image/png': buf => buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/gif': buf => buf.slice(0, 6).toString('latin1') === 'GIF87a' || buf.slice(0, 6).toString('latin1') === 'GIF89a',
  'image/webp': buf => buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP',
  'video/mp4': buf => buf.slice(4, 8).toString('latin1') === 'ftyp',
  'video/quicktime': buf => buf.slice(4, 8).toString('latin1') === 'ftyp' || buf.slice(4, 12).toString('latin1').startsWith('moov'),
  'video/webm': buf => buf.slice(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
  'video/ogg': buf => buf.slice(0, 4).toString('latin1') === 'OggS'
};

const TAMANHO_ASSINATURA = 32;

function assinaturaConfere(buffer, mimetype) {
  const mime = String(mimetype || '').split(';')[0].toLowerCase();
  const verificador = ASSINATURAS[mime];
  if (!verificador) return true; // formato não mapeado: MIME/extensão já filtraram
  // Fixtures mínimas válidas (ex.: JPEG de 4 bytes) precisam passar; formatos que
  // exigem mais bytes falham naturalmente na comparação abaixo.
  if (!buffer || buffer.length < 4) return false;
  try { return Boolean(verificador(buffer)); } catch (_) { return false; }
}

/** Lê os primeiros bytes do arquivo já gravado em disco (upload via diskStorage). */
async function lerCabecalhoArquivo(caminhoAbsoluto) {
  let handle;
  try {
    handle = await fs.promises.open(caminhoAbsoluto, 'r');
    const buffer = Buffer.alloc(TAMANHO_ASSINATURA);
    const { bytesRead } = await handle.read(buffer, 0, TAMANHO_ASSINATURA, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
}

/**
 * Valida o conteúdo real de um arquivo recebido pelo multer (disco ou memória).
 * Retorna mensagem de erro ou null. Arquivo inválido é removido do disco.
 */
async function validarConteudoRecebido(file) {
  if (!file) return 'Arquivo não enviado';
  try {
    const cabecalho = file.buffer
      ? file.buffer.subarray(0, TAMANHO_ASSINATURA)
      : (file.path ? await lerCabecalhoArquivo(file.path) : null);
    if (!cabecalho || cabecalho.length === 0) return 'Arquivo vazio ou corrompido.';
    if (!assinaturaConfere(cabecalho, file.mimetype)) {
      if (file.path) await fs.promises.unlink(file.path).catch(() => {});
      return 'Conteúdo do arquivo não corresponde ao formato informado.';
    }
    return null;
  } catch (err) {
    if (file.path) await fs.promises.unlink(file.path).catch(() => {});
    return 'Não foi possível validar o conteúdo do arquivo.';
  }
}

function garantirDiretorios() {
  if (!isLocal) return;
  for (const pasta of PASTAS_PERMITIDAS) {
    try { fs.mkdirSync(path.join(mediaRoot, pasta), { recursive: true }); } catch (_) {}
  }
}

/** Resolve um caminho dentro do mediaRoot bloqueando path traversal. */
function resolverCaminhoLocal(asset) {
  const relativo = String(asset || '').replace(/^\/+/, '');
  if (!relativo.startsWith('uploads/')) return null;
  const semPrefixo = relativo.slice('uploads/'.length);
  const alvo = path.resolve(mediaRoot, semPrefixo);
  const raiz = mediaRoot.endsWith(path.sep) ? mediaRoot : mediaRoot + path.sep;
  if (alvo !== mediaRoot && !alvo.startsWith(raiz)) return null; // ../ bloqueado
  return alvo;
}

function multerStorage(folder) {
  if (!isLocal) return multer.memoryStorage();
  const pasta = pastaSegura(folder);
  return multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(mediaRoot, pasta);
      try {
        fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
      } catch (err) {
        cb(err);
      }
    },
    filename: (req, file, cb) => cb(null, safeFilename(file.originalname, file.mimetype))
  });
}

async function uploadFile(file, folder) {
  if (!file) throw new Error('Arquivo não enviado');
  const pasta = pastaSegura(folder);

  if (!isLocal) {
    const { put } = getBlob();
    const nome = safeFilename(file.originalname, file.mimetype);
    const blob = await put(`${pasta}/${nome}`, file.buffer, {
      access: 'public',
      addRandomSuffix: true,
      contentType: file.mimetype
    });
    return blob.url;
  }

  // Disco: o multer já gravou com nome seguro. Uploads em memória são gravados aqui.
  if (file.filename) return `${PUBLIC_BASE_PATH}/${pasta}/${file.filename}`;
  const nome = safeFilename(file.originalname, file.mimetype);
  const dir = path.join(mediaRoot, pasta);
  await fs.promises.mkdir(dir, { recursive: true });
  await fs.promises.writeFile(path.join(dir, nome), file.buffer);
  return `${PUBLIC_BASE_PATH}/${pasta}/${nome}`;
}

async function uploadBuffer(buffer, filename, contentType, folder) {
  const pasta = pastaSegura(folder);
  const nome = safeFilename(filename, contentType);

  if (!isLocal) {
    const { put } = getBlob();
    const blob = await put(`${pasta}/${nome}`, buffer, {
      access: 'public',
      addRandomSuffix: true,
      contentType
    });
    return blob.url;
  }

  const dir = path.join(mediaRoot, pasta);
  await fs.promises.mkdir(dir, { recursive: true });
  await fs.promises.writeFile(path.join(dir, nome), buffer);
  return `${PUBLIC_BASE_PATH}/${pasta}/${nome}`;
}

/**
 * Remove apenas ativos gerenciados pela aplicação.
 * URLs externas (YouTube, CDNs, links do corretor) nunca são tocadas.
 * URLs antigas do Vercel Blob só são removidas quando o provedor ativo é blob.
 */
async function deleteFile(asset) {
  if (!asset) return;
  const valor = String(asset);

  if (/^https?:\/\//i.test(valor)) {
    if (!isLocal && /\.blob\.vercel-storage\.com/i.test(valor)) {
      try { getBlob().del(valor); } catch (_) {}
    }
    return; // mídia antiga/externa preservada
  }

  const caminho = resolverCaminhoLocal(valor);
  if (!caminho) return;
  try { await fs.promises.unlink(caminho); } catch (_) {}
}

function getPublicUrl(asset, baseUrl = '') {
  const valor = String(asset || '');
  if (!valor) return '';
  if (/^https?:\/\//i.test(valor)) return valor;
  const caminho = valor.startsWith('/') ? valor : `${PUBLIC_BASE_PATH}/${valor}`;
  return baseUrl ? `${String(baseUrl).replace(/\/$/, '')}${caminho}` : caminho;
}

async function fileExists(asset) {
  const valor = String(asset || '');
  if (!valor) return false;
  if (/^https?:\/\//i.test(valor)) {
    try {
      const res = await fetch(valor, { method: 'HEAD' });
      return res.ok;
    } catch (_) {
      return false;
    }
  }
  const caminho = resolverCaminhoLocal(valor);
  if (!caminho) return false;
  try {
    await fs.promises.access(caminho, fs.constants.R_OK);
    return true;
  } catch (_) {
    return false;
  }
}

function describe() {
  return {
    provider,
    mediaRoot: isLocal ? mediaRoot : null,
    publicBasePath: PUBLIC_BASE_PATH,
    persistente: isLocal ? undefined : true
  };
}

module.exports = {
  provider,
  isLocal,
  mediaRoot,
  publicBasePath: PUBLIC_BASE_PATH,
  EXTENSOES_BLOQUEADAS,
  safeFilename,
  validarUpload,
  assinaturaConfere,
  validarConteudoRecebido,
  garantirDiretorios,
  multerStorage,
  uploadFile,
  uploadBuffer,
  deleteFile,
  getPublicUrl,
  fileExists,
  describe
};
