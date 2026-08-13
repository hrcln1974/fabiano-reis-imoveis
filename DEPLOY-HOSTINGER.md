# Deploy na Hostinger — Imobiliária Fabiano Reis V7.1 Premium

Guia operacional para publicar a aplicação Node.js na Hostinger (VPS/Cloud com
Node.js) usando PostgreSQL/Neon e storage em disco persistente.

> Todos os comandos abaixo foram escritos a partir do código real deste pacote.
> Os passos que dependem do painel da Hostinger e do banco em nuvem precisam ser
> executados e validados por você no ambiente real — não há como validá-los aqui.

## 1. Requisitos

| Item | Valor |
| --- | --- |
| Node.js | 20 ou superior (`engines.node: >=20`) |
| Banco | PostgreSQL (Neon, Supabase ou Postgres gerenciado) |
| Startup file | `server.js` |
| Porta | fornecida pela Hostinger em `process.env.PORT` |
| Storage | diretório persistente definido em `MEDIA_ROOT` |

## 2. Criar a aplicação Node.js

1. Painel Hostinger → **Websites / VPS → Node.js**.
2. Versão do Node: **20 LTS** (ou superior).
3. Diretório da aplicação: por exemplo `/home/usuario/apps/fabiano-reis`.
4. **Startup file:** `server.js`.
5. Envie o conteúdo deste pacote para o diretório da aplicação (Git, SFTP ou
   upload do ZIP + extração). Não envie `node_modules/` nem `.env`.

## 3. Variáveis de ambiente

Configure no painel (ou em `.env` no diretório da aplicação) — use
`.env.example` como referência:

```
NODE_ENV=production
SITE_URL=https://www.seudominio.com.br
DATABASE_URL=postgresql://usuario:senha@host.neon.tech/neondb?sslmode=require
JWT_SECRET=<48+ caracteres aleatórios>
CORS_ORIGIN=https://www.seudominio.com.br
TRUST_PROXY=1
STORAGE_PROVIDER=local
MEDIA_ROOT=/home/usuario/media
WHATSAPP_NUMBER=5521991822134
```

Gerar o `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Comportamento em produção (implementado em `server.js`):

- `JWT_SECRET` ausente ou com menos de 24 caracteres → a aplicação **não inicia**.
- `DATABASE_URL` ausente → `/health` responde `503` e as rotas `/api` retornam
  erro claro em vez de gravar em SQLite silenciosamente.
- `TRUST_PROXY=1` faz o Express respeitar `X-Forwarded-Proto`, necessário para
  cookies `Secure` atrás do proxy HTTPS da Hostinger.

## 4. Storage persistente

```bash
mkdir -p /home/usuario/media/imagens /home/usuario/media/videos
chmod 750 /home/usuario/media
```

- `MEDIA_ROOT` deve ficar **fora** da pasta de deploy, para que novos deploys
  não apaguem as fotos e vídeos já enviados.
- A aplicação serve esse diretório em `/uploads` com `Content-Type` controlado,
  sem execução de scripts e com proteção contra path traversal.
- Se você vem do Vercel Blob, migre as mídias antes de trocar o provedor:

```bash
STORAGE_PROVIDER=local MEDIA_ROOT=/home/usuario/media npm run migrate:media
```

O script baixa cada mídia remota, confere o checksum SHA-256, grava no disco e
atualiza o banco. Ele é **não destrutivo**: nada é apagado no Blob.

## 5. Instalar dependências e preparar o banco

```bash
cd /home/usuario/apps/fabiano-reis
npm ci --omit=dev   # ou: npm install --production
npm run check       # auditoria de estrutura/segurança do pacote
```

O schema (tabelas, índices e colunas incrementais) é criado/atualizado
automaticamente na primeira inicialização com `DATABASE_URL` configurada
(ver `db-adapter.js`). Para migrar dados de um SQLite anterior:

```bash
npm run migrate:vercel   # SQLite -> PostgreSQL (mantém o SQLite intacto)
```

Criar o primeiro acesso do corretor:

```bash
ADMIN_NAME="Fabiano Reis" ADMIN_EMAIL="corretor@dominio.com" \
ADMIN_PASSWORD="<senha forte>" npm run admin:create
```

## 6. Iniciar e validar

```bash
npm start           # a Hostinger normalmente faz isso pelo painel
```

Checklist de validação no ambiente real:

```bash
curl -s https://www.seudominio.com.br/health          # {"status":"ok","banco":"ok"}
curl -si https://www.seudominio.com.br/ | head -20    # 200 + cabeçalhos de segurança
curl -si https://www.seudominio.com.br/dashboard.html # 302 sem sessão
curl -s https://www.seudominio.com.br/api/imoveis     # lista pública
curl -s https://www.seudominio.com.br/sitemap.xml     # URLs com o domínio de SITE_URL
```

Depois, no navegador: login do corretor, cadastro de imóvel, upload de foto,
upload de vídeo, envio de lead pelo site e leitura do lead no painel.

## 7. Domínio, HTTPS e cookies

1. Aponte o domínio para a aplicação no painel.
2. Ative o certificado SSL (Let's Encrypt) — obrigatório: o cookie de sessão é
   `HttpOnly; Secure; SameSite=Lax` em produção e não funciona em HTTP puro.
3. Use o mesmo domínio em `SITE_URL` e `CORS_ORIGIN` para manter canônicas e
   CORS coerentes.

## 8. Operação

- **Logs:** painel Hostinger → aplicação Node.js → Logs.
- **Reinício após alterar variáveis:** obrigatório (as variáveis são lidas na
  inicialização).
- **Backup:** banco pelo provedor (Neon tem branch/restore) e `MEDIA_ROOT` por
  `tar -czf media-$(date +%F).tar.gz /home/usuario/media`.
- **Monitoramento:** aponte o uptime check para `/health`.

## 9. Troubleshooting

| Sintoma | Causa provável | Ação |
| --- | --- | --- |
| App não inicia com erro de `JWT_SECRET` | variável ausente/curta | defina 48 caracteres aleatórios |
| `/health` com `"banco":"erro"` | `DATABASE_URL` inválida ou IP sem acesso | revise a string e o `sslmode=require` |
| Login “funciona” mas o painel volta ao login | cookie `Secure` sem HTTPS ou `TRUST_PROXY` desligado | ative SSL e `TRUST_PROXY=1` |
| Fotos desaparecem após deploy | `MEDIA_ROOT` dentro da pasta de deploy | mova para fora e rode `migrate:media` |
| Upload retorna 400 | extensão/MIME não permitidos ou arquivo acima do limite | use JPG/PNG/WebP/GIF até 5 MB; vídeo MP4/WebM/OGG/MOV até 50 MB |
| CSS/JS antigos após atualizar | cache do navegador/CDN | force reload e limpe o cache do painel |
| CORS bloqueado | `CORS_ORIGIN` diferente do domínio real | ajuste a variável e reinicie |
