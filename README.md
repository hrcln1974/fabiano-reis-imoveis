# Imobiliária Fabiano Reis — Site + Painel do Corretor

Versão **8.0.0 Premium** — produção em **Hostinger Cloud** (Node.js + Express + PostgreSQL/Neon + storage persistente). Vercel continua suportada, mas é **opcional**.

Site institucional de imóveis com painel administrativo do corretor: cadastro de
imóveis, galeria de fotos e vídeos, destaque na home, captação e gestão de leads.

- Corretor: Fabiano Reis de Araújo — CRECI-RJ 93.426
- Contato do site: WhatsApp (21) 97266-4423 · Telefone (21) 99182-2134 · fabianooficialcorretor@gmail.com
- Atendimento: segunda a sábado, 8:00 – 16:00 · Travessa Arlindo Carreiro, 451

> Todos os dados comerciais acima já constavam no projeto original e foram preservados.

---

## Documentação

| Arquivo | Conteúdo |
| --- | --- |
| `DEPLOY-HOSTINGER.md` | passo a passo do deploy na Hostinger, variáveis, storage persistente, validação e troubleshooting |
| `SECURITY.md` | controles de segurança implementados (auth, CSRF, rate limit, upload, cabeçalhos, validação) |
| `DATABASE.md` | tabelas, chaves, índices, migrações e backup |
| `CHANGELOG.md` | histórico de versões |
| `.env.example` | todas as variáveis de ambiente lidas pelo código |

---

## Tecnologia

| Camada | Stack |
| --- | --- |
| Backend | Node.js 20+ · Express 4 |
| Frontend | HTML5 · CSS3 · JavaScript (sem framework) |
| Banco (local) | SQLite 3 — pacote `sqlite3` (opcional) ou driver nativo `node:sqlite` (Node 22.5+), com fallback automático |
| Banco (produção) | PostgreSQL / Neon (`@neondatabase/serverless`) |
| Mídia | Camada abstrata `storage/` — provedor `local` (disco persistente, padrão) ou `blob` (Vercel Blob, opcional) |
| Autenticação | JWT em cookie **HttpOnly** + `bcryptjs` |
| Deploy | Hostinger Cloud / VPS (`server.js`) — Vercel opcional (`api/index.js` + `vercel.json`) |

A troca SQLite → PostgreSQL é automática: se `DATABASE_URL` existir, o adaptador
(`db-adapter.js`) usa Neon; caso contrário, usa SQLite local (apenas desenvolvimento).

O armazenamento de mídia é escolhido por `STORAGE_PROVIDER`:

| Valor | Comportamento |
| --- | --- |
| `local` (padrão fora da Vercel) | grava em `MEDIA_ROOT` (padrão `public/uploads/`) e serve em `/uploads/...` |
| `blob` | grava no Vercel Blob (exige `@vercel/blob` + `BLOB_READ_WRITE_TOKEN`) |

Mídias antigas com URL absoluta (`https://...blob.vercel-storage.com/...`) continuam
sendo exibidas normalmente em qualquer provedor e **nunca** são apagadas pela troca.

## Requisitos

- Node.js **20 ou superior** (recomendado **22.5+**: permite rodar sem compilar o `sqlite3`, usando o driver nativo `node:sqlite`)
- npm 10+
- (opcional, produção) conta Vercel com Postgres/Neon e Blob Store

## Instalação

```bash
npm install
cp .env.example .env   # preencha os valores necessários
```

O `sqlite3` é uma dependência **opcional**: se a máquina não tiver toolchain de
compilação nativa, a instalação continua e o app usa o driver nativo
`node:sqlite` (Node 22.5+). Para forçar o pacote nativo: `npm install sqlite3`.

## Execução local

```bash
npm start        # http://localhost:3000
npm run dev      # com nodemon (requer nodemon instalado)
```

Criar o usuário do corretor (não existe cadastro de corretor pela interface):

```bash
ADMIN_EMAIL=seu@email.com ADMIN_PASSWORD=umaSenhaComMais12Chars npm run admin:create
```

Acesse a home → **Acesso do Corretor** → login → `/dashboard.html`.

## Build

O projeto é servido diretamente por Node/Express: **não há etapa de bundling**.

- Validação de entrega: `npm run check`
- Pacote de release em `release/`: `npm run build:release`
- Na Vercel, `vercel-build` executa a validação (`preflight.js`)

## Testes

```bash
npm run check        # estrutura, sintaxe, dependências, segurança, SEO, acessibilidade
npm run test:smoke   # teste funcional da API (sobe o servidor em banco isolado)
```

O `test:smoke` valida 27 pontos: login correto/incorreto, cookie `HttpOnly`,
proteção de `/dashboard.html`, 401 nas rotas do corretor, 403 para POST de
origem externa, validação de imóvel e de lead, upload de foto aceito e formato
recusado, vídeo por URL (válida e inválida), listagem de mídias, desativação de
imóvel e cabeçalhos de segurança. Ele usa um banco temporário (`SQLITE_FILE`) e
não altera `database.db` nem os uploads reais.

Não há suíte de testes unitários.

Roteiro manual recomendado após qualquer alteração:

1. `npm start` e abrir `http://localhost:3000` (console do navegador sem erros)
2. Enviar o formulário de contato → lead deve aparecer no painel
3. Login do corretor → criar/editar/desativar imóvel
4. Enviar fotos e vídeos, definir foto principal, excluir mídia
5. Conferir a home em 390px, 768px e 1440px

## Deploy

### Hostinger Cloud (produção recomendada — V7.1)

1. **Node.js**: selecione a versão **20 ou superior** no painel.
2. **Startup file / comando**: `server.js` (`npm start`). A porta é dinâmica
   (`process.env.PORT`), portanto não fixe 3000.
3. **Build/Install**: `npm install` (use `npm ci --omit=dev` se preferir instalação limpa).
4. **Variáveis de ambiente** (painel da Hostinger, nunca no Git):

   ```env
   NODE_ENV=production
   SITE_URL=https://seudominio.com.br
   TRUST_PROXY=1
   JWT_SECRET=<48+ caracteres aleatórios>
   CORS_ORIGIN=https://seudominio.com.br,https://www.seudominio.com.br
   DATABASE_URL=<string do Neon com sslmode=require>
   STORAGE_PROVIDER=local
   MEDIA_ROOT=/home/USUARIO/media/fabiano-reis
   ```

5. **Storage persistente**: crie o diretório de `MEDIA_ROOT` **fora** da pasta de
   deploy (para não ser sobrescrito em publicações) e garanta permissão de escrita
   para o usuário do Node. O Express serve esse diretório em `/uploads/...`,
   mantendo as URLs já gravadas no banco.
6. **Usuário corretor** (uma vez, com `DATABASE_URL` de produção):
   `ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run admin:create`
7. **HTTPS/domínio**: ative o SSL no painel e aponte o domínio. Com `TRUST_PROXY=1`
   o cookie de sessão sai como `Secure` e as URLs canônicas usam `https`.
8. **Verificação**: `GET /health` deve responder `{"ok":true}` com `banco.conectado: true`.

Migração de mídia que ainda estiver na Vercel (não destrutiva, exige confirmação):

```bash
npm run migrate:media              # simulação: apenas lista o que seria copiado
npm run migrate:media -- --confirm # copia, valida por SHA-256 e atualiza o banco
```

O script nunca apaga a origem e mantém a URL antiga em `imovel_midias.url_externa`.

### Vercel (opcional / legado)

1. Crie o projeto a partir do repositório (sem framework preset).
2. Configure as variáveis de ambiente:
   - `DATABASE_URL` — string de conexão Neon
   - `JWT_SECRET` — segredo forte e exclusivo
   - `CORS_ORIGIN` — domínio público do site
   - `BLOB_READ_WRITE_TOKEN` — token do Blob Store (criado ao conectar o store)
3. `npm run migrate:vercel` para migrar dados/mídia do SQLite local (opcional).
4. `ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run admin:create` com `DATABASE_URL` apontando para o Neon.
5. Deploy. A função serverless é `api/index.js`, que reexporta `server.js`.

### Host Node tradicional / VPS

```bash
npm ci --omit=dev
NODE_ENV=production JWT_SECRET=... node server.js
```

Use um proxy reverso com HTTPS (o cookie de sessão usa `Secure` em produção).

## Configurações pendentes ([CONFIGURAR])

| Item | Onde | Observação |
| --- | --- | --- |
| `JWT_SECRET` | env | obrigatório em produção (mín. 24 caracteres); o servidor se recusa a iniciar sem ele |
| `DATABASE_URL` | env | sem ela o app usa SQLite local (não usar em produção) |
| `STORAGE_PROVIDER` / `MEDIA_ROOT` | env | `local` + caminho persistente na Hostinger |
| `BLOB_READ_WRITE_TOKEN` | env | somente se `STORAGE_PROVIDER=blob` |
| `SITE_URL` | env | domínio oficial usado em canônicas, Open Graph e sitemap |
| `TRUST_PROXY` | env | `1` atrás do proxy/HTTPS da Hostinger |
| `CORS_ORIGIN` | env | domínio público; sem ela vale a lista padrão em `server.js` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | env (uso pontual) | criação do corretor via `npm run admin:create` |
| Domínio canônico | `public/index.html`, `public/robots.txt`, `public/sitemap.xml` | hoje aponta para `imobiliaria-fabiano-oficial.vercel.app`; troque ao usar domínio próprio |
| `banner-alto-padrao.png` | `public/uploads/imagens/` | **[IMAGEM PENDENTE]** — não veio no pacote; a home exibe `/img/placeholder.svg` |
| `foto-corretor-v5.png` | `public/uploads/imagens/` | **[IMAGEM PENDENTE]** — idem |

## Integrações

- **WhatsApp**: links diretos `wa.me/5521991822134` (botão flutuante e redes sociais).
- **Instagram / Facebook**: links do corretor no cartão de apresentação.
- **Formulário de contato**: grava lead real via `POST /api/leads` (persistido no banco e visível no painel). Não envia e-mail — para notificação por e-mail é necessário integrar um serviço externo (SMTP/Resend) — **[NÃO CONFIGURADO]**.
- **Vercel Blob**: upload de fotos (até 5 MB) e vídeos (até 50 MB), com client upload para arquivos maiores que o limite de request das Functions.
- **Vídeos por URL**: aceita MP4/WebM/MOV diretos e links de YouTube/Vimeo (embed).

## Estrutura

```
.
├── api/
│   └── index.js                 # entrada serverless da Vercel (reexporta server.js)
├── docs/
│   └── historico/               # relatórios e changelogs das versões anteriores
├── public/                      # front-end estático servido pelo Express
│   ├── index.html               # home pública
│   ├── dashboard.html           # painel do corretor (noindex, protegido no servidor)
│   ├── script.js                # lógica da home (imóveis, galeria, leads, login)
│   ├── dashboard.js             # lógica do painel (CRUD, mídias, leads)
│   ├── style.css                # design system do site
│   ├── img/placeholder.svg      # fallback de imagem pendente
│   ├── robots.txt, sitemap.xml  # SEO técnico
│   └── uploads/                 # mídia local (fora do Git)
├── storage/
│   └── index.js                 # camada de storage (local | blob) + validação de upload
├── scripts/
│   ├── create-admin.js          # cria/atualiza o usuário corretor
│   ├── migrate-media.js         # migra mídia remota → storage local (não destrutivo)
│   ├── smoke-test.js            # teste funcional da API (npm run test:smoke)
│   ├── migrate-sqlite-to-postgres.js
│   └── build-release.js
├── db-adapter.js                # SQLite ↔ PostgreSQL/Neon com a mesma API
├── db-sqlite-node.js            # driver SQLite nativo (node:sqlite), fallback do pacote sqlite3
├── server.js                    # Express: rotas, autenticação, uploads, leads
├── preflight.js                 # check de entrega (npm run check)
├── vercel.json                  # roteamento da Vercel
└── .env.example
```

### Principais rotas da API

| Método | Rota | Acesso |
| --- | --- | --- |
| POST | `/api/login`, `/api/logout` | público (login com limite de tentativas) |
| GET | `/api/imoveis`, `/api/imoveis/:id`, `/api/imoveis/:id/midias` | público (somente ativos) |
| GET | `/api/admin/imoveis` | corretor |
| POST/PUT/DELETE | `/api/imoveis...` | corretor |
| POST/DELETE | `/api/imoveis/:id/fotos`, `/videos`, `/imagens/...` | corretor |
| POST | `/api/leads` | público (validado) |
| GET/PUT/DELETE | `/api/leads` | corretor |
| GET | `/api/corretor`, `/api/health`, `/health` | público |

## Segurança implementada

- Sessão em cookie `HttpOnly` + `SameSite=Lax` (+ `Secure` em produção); `/dashboard.html` é validado no servidor antes de ser servido.
- Senhas com `bcrypt`; resposta genérica no login para reduzir enumeração de contas.
- Limite de 10 tentativas de login por IP a cada 10 minutos.
- Cabeçalhos: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Resource-Policy`, HSTS em produção; `X-Powered-By` desativado.
- CORS com lista de origens permitidas e credenciais.
- Validação de entrada em login, cadastro, leads e no cadastro de imóveis (listas fechadas de tipo/operação, limites numéricos e de texto); escape de HTML no front (`escapeHtml`).
- Proteção de origem (CSRF) nas rotas `/api` de escrita: `Origin` de terceiros recebe 403.
- Rate limiting: login (10/10 min), leads (8/10 min), cadastro (5/h) e uploads (60/10 min), por IP.
- Erros internos retornam mensagem genérica; stack, `err.code` e detalhes de ambiente ficam somente no log do servidor.
- Upload restrito por MIME type **e** extensão: extensões executáveis (`.php`, `.js`, `.exe`, `.sh`, `.bat`, `.cgi`, `.ps1`, `.svg`, `.html`, entre outras) são recusadas com 400.
- Nome de arquivo sempre regenerado no servidor (timestamp + aleatório + base saneada): path traversal (`../`, caminhos absolutos, `\`) é neutralizado e a gravação é confinada ao `MEDIA_ROOT`.
- `Content-Security-Policy` aplicada (ajustada às páginas atuais; `CSP_DISABLED=1` apenas para depuração).
- `trust proxy` configurável para cookies `Secure` e URLs corretas atrás do proxy HTTPS.
- Health check `/health` verifica aplicação + banco sem expor conexão, versões internas ou segredos.
- Nenhum segredo versionado (`.env` e afins ignorados pelo `.gitignore`).

## Observações e limitações

- Os limitadores de requisição são em memória do processo: em ambiente serverless com múltiplas instâncias ele é por instância. Para bloqueio global, use um store compartilhado (Redis/Postgres).
- Em Vercel o filesystem é efêmero: naquele host mantenha `STORAGE_PROVIDER=blob`. Na Hostinger use `local` com `MEDIA_ROOT` em diretório persistente.
- Se o plano contratado não oferecer disco persistente confiável, a alternativa documentada é manter `STORAGE_PROVIDER=blob` (ou outro object storage S3-compatível), avaliando persistência, custo, tráfego e backup antes de migrar — a migração nunca ocorre automaticamente.
- O formulário de contato registra o lead no banco, mas **não** dispara e-mail/WhatsApp automático.
- As duas imagens de identidade visual (banner e foto do corretor) não vieram no pacote recebido; enquanto não forem enviadas, o site mostra um placeholder identificado.
- Testes automatizados cobrem a API (`npm run test:smoke`) e a estrutura/entrega (`npm run check`); não há testes de interface automatizados — a verificação visual é o roteiro manual acima.
- `npm audit` não pôde ser executado no ambiente usado nesta auditoria (registry sem endpoint de audit). Rode `npm audit` na sua máquina/CI para o parecer de vulnerabilidades das dependências.

## Histórico

Consulte `CHANGELOG.md` e `docs/historico/` (documentação das versões 3.x a 6.1).


## V8 Premium — entregue

- Recuperação de senha com token aleatório, hash SHA-256 no banco, expiração de 30 minutos e uso único.
- Política de senha de recuperação: 12+ caracteres, uma maiúscula e um número.
- Notificação de novos leads por Resend com até 3 tentativas e fallback de desenvolvimento.
- Dashboard com exportação CSV de leads e JSON de imóveis.
- Endpoint de série histórica de leads (`/api/admin/leads-chart?days=30`).
- Tema claro/escuro persistente no painel.
- Páginas dedicadas `forgot-password.html` e `reset-password.html`.
- Banco SQLite e PostgreSQL/Neon recebem a mesma migração da tabela de recuperação.
- Nenhum segredo real é incluído no pacote.

### Configuração rápida do e-mail

Em produção, configure `RESEND_API_KEY`, `EMAIL_FROM` e `ADMIN_EMAIL`.
Em desenvolvimento, a recuperação de senha imprime o link no terminal, permitindo
testar todo o fluxo sem enviar e-mail real.

### Verificação local

Use Node.js 22.5+ para aproveitar o driver `node:sqlite` sem compilação nativa:

```bash
npm install
npm run check
npm run test:smoke
```

Depois crie o primeiro corretor:

```bash
ADMIN_EMAIL=seu@email.com ADMIN_PASSWORD='UmaSenhaForte123' npm run admin:create
npm start
```

Acesse `/`, faça login e teste **Esqueceu a senha?**. 
