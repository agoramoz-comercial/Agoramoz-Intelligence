# CLAUDE.md — Agoramoz Construction Intelligence OS

## Skills sempre ativas neste repositório
Em **todas** as sessões, antes de trabalho material:
1. Carregar a skill `zabataina-3000` (instalada na conta). É a governação: diagnóstico antes de prescrição, evidência, Zero-Skip (só VERIFIED conta como concluído), aprovação humana para ações externas ou irreversíveis.
2. Aplicar o **CODEFORGE 3000** (`docs/codeforge-3000.md`) a toda a engenharia de software: requisitos com ID, mapeamento funcional (nenhum componente interativo sem comportamento definido), testes ligados a requisitos, "não há execução fabricada".
3. Aplicar o **WIE-X v4.0** (`docs/wie-x-v4.md`) ao roteamento por complexidade (L0–L4), ao Implementation Blueprint e à economia de tokens.

**Economia de tokens (WIE-X M09).** Não ler estes documentos inteiros em cada tarefa: ler só a secção relevante (Grep ou leitura com offset). Usar carregamento progressivo, diffs focados e testes dirigidos. Não lançar subagentes para trabalho trivial; os agentes lógicos são papéis que o Claude assume em sequência. Nunca poupar tokens à custa de testes, segurança ou requisitos.

## Fundação do produto
O texto canónico está em `docs/agoramoz-os/FOUNDATION-v0.1.md`. Ler a secção relevante antes de cada módulo. Diagnóstico e ADRs em `docs/architecture/`.

### Regras invioláveis (resumo; o detalhe está na fundação)
- **Multitenant (§11).** Toda a entidade de negócio tem `tenant_id`. O tenant vem só da identidade autenticada (token assinado + membership ativa), nunca do payload. Acesso cruzado devolve 404. Falha de isolamento bloqueia o release.
- **Autorização.** Server-side, deny by default, RBAC + ABAC por projeto, segregação de funções.
- **Auditoria append-only.** Toda a mutação material grava um `audit_events` na mesma transação.
- **Versões.** Nunca sobrescrever nem apagar. Nova revisão faz da anterior SUPERSEDED. Apenas uma CURRENT.
- **Dinheiro e datas.** Dinheiro nunca em float e sempre com moeda; datas sempre com fuso. Estimado ≠ real, reportado ≠ aprovado, potencial ≠ aprovado.
- **Dados em falta.** Marcar `NÃO DISPONÍVEL`, com impacto e próxima ação segura. Nunca inventar dados, aprovações ou conformidade legal.
- **Classes de aprovação (§10).**
  - 0 a 1: avançar com log.
  - 2 (schema partilhado, integração de teste, importação): responsável técnico.
  - 3 (produção, deploy, e-mail externo, financeiro, permissões, publicação): aprovação humana explícita.
  - 4: dupla aprovação.
- **Pronto (§30).** Sem testes executados, o estado é `IMPLEMENTADO, NÃO VALIDADO` ou `PROPOSTO, NÃO IMPLEMENTADO`.
- **Relatório de alterações (§31).** Incluir `files_created`, `files_modified`, `files_deleted`, `migrations_created`, `tests_created`, `commands_executed`, `commands_not_executed` e `risks_open`.

## Mapa do repositório
- `src/`: frontend React 18, Vite e framer-motion (login, onboarding, dashboard). Publicado em https://agoramoz-login.vercel.app. `src/lib/api.ts` é o cliente da API e da sessão. Login, registo e recuperação de senha estão ligados à API real (AGZ-S1); `admin`/`admin01` foi removido.
- `server/`: API Hono com Postgres (monólito modular).
  - `db/migrations.ts`: migrações SQL ordenadas e imutáveis, registadas em `schema_migrations` e aplicadas sozinhas no arranque.
  - `db/client.ts`: pg Pool (produção) e `migrate`. `db/pglite.ts`: PGlite (desenvolvimento e testes).
  - `auth/`: token HMAC.
  - `authz/policy.ts`: RBAC e ABAC.
  - `storage/`: validação por magic bytes. `storage.ts` guarda em disco local; `blob.ts` usa o Vercel Blob privado (produção).
  - `modules/{tenancy,projects,documents,audit}`: serviços com regras de negócio.
  - `app.ts`: rotas finas `/api/v1`.
  - `test/`: testes unitários, e2e e adversariais.
- `api/index.ts`: entrada da API de produção (Vercel Function); `vercel.json` reencaminha `/api/*` para ela. Precisa de `DATABASE_URL` (Neon), `AGZ_AUTH_SECRET` e `BLOB_READ_WRITE_TOKEN`.

## Comandos
- `AGZ_AUTH_SECRET=$(openssl rand -hex 32) npm run dev:api` e `npm run dev`: API local na porta 8787 (PGlite persistente em `.data/`), com proxy `/api` no Vite.
- `npm run test:server`: vitest com PGlite, sem serviços externos.
- `npm run typecheck`: frontend e servidor.
- `npm run build`: frontend.
- Deploy (via oficial, CLI): preview `npx vercel deploy --yes --scope samussenes-projects --project agoramoz-login`; produção acrescenta `--prod` e exige aprovação humana explícita (Classe 3). Smoke via Vercel Sandbox antes e depois.
- Variáveis de ambiente do servidor: `AGZ_AUTH_SECRET` (≥ 32 caracteres, nunca no código), `DATABASE_URL` e `BLOB_READ_WRITE_TOKEN` (produção).

## Convenções
- A lógica de negócio fica em `server/modules/*`, nunca nas rotas.
- Todas as queries filtram por `tenant_id`.
- Validação com zod. Erros estruturados com `AppError`, sem stack trace para o cliente.
- Cada funcionalidade nova inclui teste adversarial de isolamento e de permissão.
- Commits na branch de trabalho; nada de deploy nem de base de produção sem aprovação explícita.
