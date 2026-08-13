# Banco de dados — Imobiliária Fabiano Reis V7.1 Premium

- **Produção:** PostgreSQL / Neon via `@neondatabase/serverless` (`DATABASE_URL`).
- **Desenvolvimento:** SQLite (`sqlite3` ou driver nativo `node:sqlite`).
- O adaptador `db-adapter.js` escolhe o modo automaticamente e converte
  placeholders `?` para `$n` no PostgreSQL. **Todas** as consultas são
  parametrizadas.

## Tabelas

### `usuarios`
`id`, `nome`, `email` (único), `senha` (hash bcrypt), `tipo` (`cliente`|`corretor`),
`ativo`, `criado_em`.

### `imoveis`
`id`, `titulo`, `descricao`, `preco`, `tipo`, `operacao`, `endereco`, `numero`,
`bairro`, `cidade`, `cep`, `quartos`, `banheiros`, `area`, `garagem`, `piscina`,
`destaque`, `ativo`, `criado_em`.

### `imovel_midias`
`id`, `imovel_id` → `imoveis(id)` **ON DELETE CASCADE**, `tipo` (`imagem`|`video`),
`arquivo`, `url_externa`, `ordem`, `principal`, `criado_em`.

### `leads`
`id`, `nome`, `email`, `telefone`, `whatsapp`, `mensagem`, `imovel_id` →
`imoveis(id)` **ON DELETE SET NULL**, `tipo_interesse`, `status` (`novo` por
padrão), `orcamento`, `criado_em`.

### `depoimentos`
`id`, `nome`, `cidade`, `texto`, `nota`, `aprovado`, `criado_em`.
Somente registros com `aprovado = 1` aparecem no site.

## Índices

Criados/atualizados na inicialização (idempotentes, `CREATE INDEX IF NOT EXISTS`)
tanto no PostgreSQL quanto no SQLite:

| Índice | Consulta atendida |
| --- | --- |
| `idx_imoveis_ativo` | filtro base de publicação |
| `idx_imoveis_listagem` (`ativo, destaque, criado_em`) | home (destaques/recentes) e catálogo |
| `idx_imoveis_operacao`, `idx_imoveis_tipo` | filtros de venda/aluguel e tipo |
| `idx_imoveis_cidade_bairro` | busca por localização |
| `idx_imoveis_preco` | faixa de preço |
| `idx_midias_imovel`, `idx_midias_imovel_tipo` | galeria de fotos/vídeos por imóvel |
| `idx_leads_criado`, `idx_leads_status`, `idx_leads_imovel` | painel de leads |
| `idx_depoimentos_aprovado` | depoimentos publicados |

## Migrações

O schema é aplicado de forma **incremental e não destrutiva** na inicialização
(`initDb()` no SQLite, `ensureSchema()` no PostgreSQL): novas tabelas com
`IF NOT EXISTS`, novas colunas com `ADD COLUMN IF NOT EXISTS`. Nenhum `DROP` ou
`DELETE` automático é executado.

Scripts disponíveis:

```bash
npm run migrate:vercel   # copia dados do SQLite local para o PostgreSQL (origem intacta)
npm run migrate:media    # baixa mídias do Vercel Blob para o disco e valida SHA-256
npm run admin:create     # cria/atualiza o usuário corretor (ADMIN_* no ambiente)
```

## Boas práticas adotadas

- Sem `SELECT *` em rotas públicas de listagem sensível (sitemap, imagens,
  depoimentos selecionam colunas explícitas). Rotas administrativas ainda usam
  `SELECT *` no registro completo do imóvel — pendência conhecida, sem impacto
  de segurança porque exigem sessão de corretor.
- Exclusão de imóvel remove mídias por `ON DELETE CASCADE` e desvincula leads
  por `ON DELETE SET NULL` (histórico comercial preservado).
- Backup recomendado: snapshot/branch no Neon + `tar` do `MEDIA_ROOT`.
