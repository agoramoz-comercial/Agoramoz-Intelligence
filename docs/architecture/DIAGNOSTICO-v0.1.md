# Diagnóstico Arquitetural v0.1 + Vertical Slice 0

**Missão:** AGZ-M001 · **Classe:** 1 (local e reversível) · **Estado:** IMPLEMENTADO E TESTADO LOCALMENTE, NÃO PUBLICADO

**Agentes lógicos (em sequência):**
- ORCHESTRATOR
- PRODUCT_ARCHITECT
- DATA_ENGINEER
- SECURITY_ENGINEER
- DOCUMENT_CONTROLLER
- QA_ENGINEER
- RED_TEAM_AUDITOR

## 1. Estado encontrado (antes desta missão)
| Área | Estado |
|---|---|
| Frontend | React 18, Vite 5, TypeScript e framer-motion. Inclui login (com registo e recuperação de senha), onboarding de 6 passos e dashboard com dados mock. Publicado na Vercel. |
| Backend / BD | NÃO DISPONÍVEL |
| Identidade | Autenticação demo no cliente (`admin`/`admin01`) com estado em `sessionStorage`. Não é segurança. |
| Tenant, auditoria, storage | Inexistentes |
| Testes | Nenhum |

## 2. Lacunas críticas
| # | Lacuna | Severidade | Tratamento |
|---|---|---|---|
| G1 | Sem isolamento multitenant | CRITICAL | Fechada no Slice 0 |
| G2 | Autenticação só no cliente | CRITICAL | Contexto server-side com token assinado e membership. Falta o IdP real. |
| G3 | Sem trilho de auditoria | HIGH | Fechada: tabela append-only com trigger |
| G4 | Sem gestão documental versionada | HIGH | Fechada no Slice 0 |
| G5 | Frontend sem ligação à API | MEDIUM | Próximo slice |
| G6 | Sem antimalware, armazenamento durável ou base de produção | HIGH | Aberta (Classe 3) |
| G7 | Requisitos legais de Moçambique | HIGH | Aberta: precisa de revisão jurídica local |

## 3. Decisões (ADRs)
- **ADR-001 — Monólito modular.** Um processo, com módulos em `server/modules/*` e fronteiras por serviço. Microserviços só com evidência (§5).
- **ADR-002 — Hono + Postgres.**
  - TypeScript partilhado com o frontend; Hono corre em Node e em Vercel Functions.
  - Postgres traz FKs compostas `(id, tenant_id)`, índices parciais e triggers, que garantem invariantes na própria base de dados.
  - PGlite dá testes reprodutíveis sem serviços externos.
  - Desvio do plano: SQL parametrizado direto em vez de Drizzle. Menos dependências; o schema fica explícito no `.sql`.
- **ADR-003 — Defesa em profundidade no isolamento.** Três camadas:
  1. O serviço filtra por `tenant_id`.
  2. As FKs compostas impedem ligar entidades de tenants diferentes.
  3. A ABAC devolve 404 para recursos de outro tenant.
  - Próximo reforço: Postgres RLS com `SET app.tenant_id` por transação.
- **ADR-004 — Storage.** Interface `ObjectStorage` com chave construída no servidor (`tenant/{t}/project/{p}/doc/{d}/r{n}-{hash}`) e escrita com `wx`, nunca sobrescrevendo. O disco local serve para desenvolvimento; em produção será S3, R2 ou Blob (Classe 3).

## 4. Vertical Slice 0 entregue
**Entidades:**
- Tenant
- User
- Membership (`TENANT_OWNER`, `TENANT_ADMIN`, `MEMBER`, `AUDITOR`)
- Project
- ProjectMember (`PROJECT_MANAGER`, `DOCUMENT_CONTROLLER`, `CONTRIBUTOR`, `READ_ONLY`)
- Document (estados §6.7)
- DocumentVersion (CURRENT ou SUPERSEDED, com sha256)
- AuditEvent

**Endpoints `/api/v1`:**
| Método | Rota | Permissão |
|---|---|---|
| POST | `/tenant/members` | tenant.invite (Owner/Admin; só um Owner concede Owner) |
| POST/GET | `/projects` | project.create (Owner/Admin) e listagem filtrada por membership |
| POST | `/projects/:id/members` | member.add (PM ou admin do tenant); o utilizador tem de ser do mesmo tenant |
| POST | `/projects/:id/documents` | document.create (PM, DocCtrl, Contributor); multipart |
| POST | `/documents/:id/versions` | version.publish (PM, DocCtrl); exige razão; recusa ficheiro idêntico |
| GET | `/documents/:id` | project.read |
| GET | `/documents/:id/versions/:rev/download` | project.read revalidada no pedido; hash verificado; `nosniff`, `no-store` |
| GET | `/audit?projectId=` | audit.read (Owner, Admin, Auditor) |

**Eventos auditados:**
- `TENANT_CREATED`
- `MEMBER_INVITED`
- `PROJECT_CREATED`
- `PROJECT_MEMBER_ADDED` e `PROJECT_MEMBER_ROLE_CHANGED`
- `DOCUMENT_UPLOADED`
- `DOCUMENT_VERSION_PUBLISHED`
- `DOCUMENT_DOWNLOADED`

## 5. Evidência de testes (executados)
`npm run test:server`: **28/28 passaram** (10 unitários e 18 e2e/adversariais).

**Fluxo e2e:** criar tenant → convidar utilizador → criar projeto → adicionar membros → upload → revisão 2 (a 1 fica SUPERSEDED) → download da revisão 1 com bytes íntegros → auditoria completa com correlationId.

**Testes adversariais (§28), todos passaram:**
- Tenant B lê documento, download ou projeto de A: 404.
- `tenant_id` forjado no body é ignorado.
- Token com tenant alheio é recusado: 401.
- Executável disfarçado de .pdf: 415.
- Path traversal é neutralizado.
- Contributor tenta publicar versão e Read-only tenta fazer upload: 403.
- Member tenta criar projeto ou ler a auditoria: 403.
- Utilizador de outro tenant num projeto: 422.
- Revisão duplicada: 409.
- UPDATE ou DELETE em `audit_events`: bloqueado pela base de dados.
- Duas versões CURRENT: bloqueado pela base de dados.
- Erros saem estruturados, sem stack trace.

`npm run typecheck` e `npm run build` passam.

## 6. Não executado (requer aprovação)
- Deploy da API e base de produção (Neon ou Supabase): Classe 3.
- Armazenamento durável, antimalware (ClamAV ou serviço gerido) e IdP real (Entra ID, OIDC) com MFA: Classe 3.

## 7. Próximos slices propostos (Fase 0 → 1)
1. **AGZ-S1:** login real (OIDC) e ligação do frontend à API (lista de projetos e documentos), substituindo a autenticação demo.
2. **AGZ-S2:** Postgres RLS, rate limiting e `idempotency-key` nos POST.
3. **AGZ-S3:** fluxo de aprovação documental (`IN_REVIEW` → `APPROVED`, com segregação de funções) e transmittals.
4. **AGZ-S4 (início da F1):** diário de obra com fotos (hash e metadados), com capacidade offline progressiva.

---
# AGZ-S1 — Login real + frontend ligado à API
**Estado:** IMPLEMENTADO E TESTADO LOCALMENTE, NÃO PUBLICADO · Classe 1 · Agentes: SECURITY_ENGINEER, PRODUCT_ARCHITECT, QA_ENGINEER, RED_TEAM_AUDITOR

**Backend.**
- Migração `0002_auth.sql` acrescenta `users.password_hash`, guardado com scrypt.
- `POST /auth/signup` cria a organização e o utilizador como TENANT_OWNER.
- `POST /auth/login` devolve um token HMAC válido 8 h. Se o utilizador pertencer a várias organizações, devolve 409 com a lista para escolher.
- `GET /auth/me` valida a sessão.
- `POST /auth/forgot` responde 202 genérico. A entrega por e-mail está **NÃO DISPONÍVEL**: precisa de um remetente aprovado (Classe 3).

**Proteções.**
- O tempo de resposta é constante e a mensagem é a mesma, quer o utilizador exista ou não (sem enumeração).
- Rate limit: 5 tentativas por 15 minutos por e-mail e IP; a seguinte recebe 429.
- Auditoria de `LOGIN_SUCCEEDED` e `LOGIN_FAILED`.
- Política de senha: 8 ou mais caracteres, com letras e números.

**Frontend.**
- `src/lib/api.ts` faz os pedidos e guarda a sessão em sessionStorage, com expiração.
- Login, registo (agora com campo **Empresa**) e recuperação de senha chamam a API.
- O `App` só abre o onboarding ou o dashboard com uma sessão válida, revalidada com `/auth/me` ao carregar.
- Os dados de demonstração `admin`/`admin01` deixaram de funcionar.

**Evidência.**
- `npm run test:server`: 37/37 (9 novos de autenticação).
- Typecheck e build passam.
- Teste no browser (Playwright, com a API local e o Vite):
  - Senha errada mostra o erro.
  - O registo leva ao onboarding com sessão criada.
  - Novo login funciona.
  - Um token forjado é rejeitado e volta ao login.

**Limitações e riscos.**
- Utilizadores com várias organizações: o frontend escolhe a primeira; falta um seletor de organização.
- Ainda sem MFA, OIDC (Entra ID ou Google), e-mail de recuperação nem revogação de sessão no servidor.
- O rate limit vive em memória; em produção com várias instâncias precisa de um store partilhado.
- O site publicado na Vercel continua com a versão antiga. Publicar esta versão exige a API em produção (Classe 3).

---
# Deploy de produção (2026-12-03)
**Estado: PUBLICADO E VERIFICADO EM PRODUÇÃO.** Classe 3, aprovada explicitamente pelo utilizador ("conecte no vercel e no neon").

| Componente | Detalhe |
|---|---|
| App + API | https://agoramoz-login.vercel.app (Vercel Functions, `api/index.ts`) |
| Base de dados | Neon Postgres via Vercel Marketplace (`DATABASE_URL`). Migrações rastreadas em `schema_migrations`. |
| Ficheiros | Vercel Blob **privado** `agoramoz-documents`, região `cpt1` (Cidade do Cabo) |
| Segredos | `AGZ_AUTH_SECRET` guardado como sensitive, nunca exposto no chat nem no código |

**Correção durante o deploy.** O primeiro preview falhou com `this.raw.headers.get is not a function`, porque usei o adaptador de Edge num runtime Node. Substituí-o por `getRequestListener` de `@hono/node-server`.

**Smoke test** (`scripts/smoke.sh`, corrido num Vercel Sandbox com rede limitada aos domínios do projeto). Preview e produção deram resultados idênticos:
- signup → TENANT_OWNER
- login → 200; senha errada → 401
- `/auth/me` → OK
- criar projeto → OK
- upload de PDF para o Blob → revisão 1; o hash do download coincide
- tenant B a ler um documento de A → 404; a fazer download → 404
- token forjado → 401
- executável disfarçado de PDF → 415
- auditoria com `PROJECT_CREATED`, `DOCUMENT_UPLOADED` e `DOCUMENT_DOWNLOADED`
- página inicial → 200

Ficaram em produção dados de teste: organizações "TESTE A/B …" com e-mails `@test.agoramoz.local`, mantidos por causa da regra de auditoria.

**Pendente.** O GitHub ainda não está ligado à Vercel (`repo_no_access`): falta instalar a app Vercel na organização `agoramoz-comercial`.

**Riscos abertos.**
- Dados fora de Moçambique (Neon em Frankfurt e Blob na Cidade do Cabo): exige revisão jurídica (§24).
- Sem MFA nem OIDC.
- O rate limit vive em memória, por instância.
- A recuperação de senha não envia e-mail.

## AGZ-S2 — Painel ligado a projetos e documentos reais (2026-12-03)
- API: `GET /auth/tenants`, `POST /auth/switch` (membership revalidada no servidor, auditoria `TENANT_SWITCHED`), `GET /projects/:id/documents` (revisão CURRENT, filtro por tenant e ABAC de projeto).
- UI: secção Projetos (criar e abrir), documentos (upload com arrastar e largar, nova revisão com motivo, download autenticado), seletor de organização no cabeçalho. O "admin" fixo foi removido.
- Evidência: 43 testes (5 novos, incluindo adversariais: outro tenant → 404, não membro do projeto → 404, troca para organização alheia → 404). E2E em browser local: projeto criado, rev. 1 → rev. 2, download, troca de organização sem fuga de dados.
- Preview `agoramoz-login-blcvejiwp` (Neon + Blob reais), smoke via Vercel Sandbox: signup ×2 OK, `/auth/tenants` 200, upload 201, lista `[DOC-1, rev 1]`, lista por outro tenant 404, switch para organização alheia 404, home 200.
- Produção (aprovada pelo utilizador, 2026-12-03): `agoramoz-login-6ax9ecgmf` → https://agoramoz-login.vercel.app. Smoke idêntico ao preview: tudo verde (tenants 200, upload 201, lista rev 1, cross-tenant 404, switch alheio 404, home 200).

## AGZ-S3 — RFIs (§6.9) (2026-12-03)
- Migração `0003_rfis`: `rfis` (numeração sequencial por projeto, `due_at timestamptz`, impacto potencial prazo/custo, responsável com FK à membership do tenant) e `rfi_responses` (append-only por trigger).
- Máquina de estados: DRAFT→OPEN (submit) →ANSWER_PENDING (acknowledge) →ANSWERED (answer, resposta oficial obrigatória) →UNDER_REVIEW (review) →ANSWER_PENDING (reopen, motivo obrigatório) | CLOSED (close); VOID só por PM/admin com motivo. Cada transição audita estado anterior/novo.
- Papéis: criar = PM/DC/CONTRIBUTOR; responder = responsável ou PM; fechar/rever = autor ou PM; READ_ONLY e AUDITOR nunca agem. A resposta não é autorização de alteração (aviso na UI).
- API: `POST/GET /projects/:id/rfis`, `GET /rfis/:id` (com `allowed` calculado no servidor), `POST /rfis/:id/transitions`, `GET /projects/:id/members`.
- Evidência: 48 testes (5 novos de RFI: ciclo completo, permissões, isolamento cross-tenant e não-membro → 404, responsável alheio → 422, data sem fuso → 422). E2E browser: criar → submeter → assumir → responder → fechar.
- Produção (aprovada, 2026-12-03): `agoramoz-login-1wca4le7b` → https://agoramoz-login.vercel.app. Smoke: criar 201 RFI-0001, ciclo até CLOSED, fechar de novo 409, outro tenant 404, data sem fuso 422, home 200.

## AGZ-S4 — Diário de obra e anexos (§6.6) (2026-12-03)
- Migração `0004_field`: `daily_logs` (um por projeto e data, `log_date` + `timezone` IANA validado, meteorologia, mão de obra ≥ 0, equipamentos, atividades, interrupções, incidentes, observações) e `attachments` genérico (DAILY_LOG | RFI; PHOTO | FILE; sha256, legenda, `taken_at timestamptz`, `validation_status` UNVALIDATED por omissão; DELETE bloqueado por trigger).
- Fluxo: DRAFT/RETURNED (editável, edições auditadas com estado anterior) → SUBMITTED → APPROVED | RETURNED (motivo obrigatório). **Segregação de funções:** quem elabora não aprova nem devolve, mesmo sendo gestor; a UI não mostra a ação e o servidor recusa (403 SEGREGATION_OF_DUTIES).
- Fotos no diário: só PNG/JPG (magic bytes), só enquanto editável. Anexos em RFIs: PDF/imagem/Office, por quem pode criar RFIs, bloqueados após CLOSED/VOID. Download verifica o hash e audita.
- API: `POST/GET /projects/:id/daily-logs`, `GET/PATCH /daily-logs/:id`, `POST /daily-logs/:id/transitions`, `POST /daily-logs/:id/attachments`, `POST /rfis/:id/attachments`, `GET /attachments/:id/download[?inline=1]`.
- Evidência: 55 testes (7 novos: data duplicada 409, fuso inválido 422, edição auditada, fotos só imagem, exe disfarçado 415, anexos append-only, SoD autor/gestor, isolamento cross-tenant e não-membro 404 em diário, lista, edição e download; anexos de RFI bloqueados após fecho). E2E browser: abrir diário, preencher, juntar foto (miniatura autenticada), submeter; autor não vê "Aprovar".
- Produção (aprovada, 2026-12-03): `agoramoz-login-au2v9ogu6` → https://agoramoz-login.vercel.app. Smoke: diário 201, data repetida 409, edição 200, foto 201, PDF no diário 415, download com hash correto, autoaprovação 403 SEGREGATION_OF_DUTIES, outro tenant 404 (diário e download), anexo RFI 201, home 200.

## AGZ-S5 — Qualidade: inspeções e NCR (§6.11) (2026-12-03)
- Migração `0005_quality`: `inspections` (INS-0001…, hold point, OPEN→PASSED|FAILED, quem concluiu e quando), `inspection_items` (PENDING|PASS|FAIL|NA, nota obrigatória em FAIL), `ncrs` (NCR-0001…, gravidade MINOR|MAJOR|CRITICAL, ligação opcional à inspeção do mesmo projeto, causa-raiz, ação corretiva, responsável, prazo `timestamptz`). Anexos alargados a INSPECTION e NCR.
- Inspeção: só conclui com todos os itens avaliados; qualquer FAIL → FAILED e permite abrir NCR pré-preenchida. **Hold point:** só é libertado por um gestor diferente de quem criou a inspeção (403 SEGREGATION_OF_DUTIES).
- NCR, estados da fundação: OPEN → CONTAINED (contenção) → ROOT_CAUSE_REVIEW (causa-raiz) → CORRECTIVE_ACTION_PENDING (ação corretiva) → READY_FOR_REINSPECTION (**exige evidência**) → CLOSED (**exige evidência e validação por gestor que não abriu a NCR**); re-inspeção falhada volta a CORRECTIVE_ACTION_PENDING com motivo; REJECTED só por gestor com motivo. Cada passo auditado com estado anterior/novo e texto.
- API: `POST/GET /projects/:id/inspections`, `GET /inspections/:id`, `PATCH /inspections/:id/items/:itemId`, `POST /inspections/:id/complete`, `POST /inspections/:id/attachments`, `POST/GET /projects/:id/ncrs`, `GET /ncrs/:id`, `POST /ncrs/:id/transitions`, `POST /ncrs/:id/attachments`.
- Evidência: 60 testes (5 novos: checklist, hold point com SoD, ciclo NCR completo com auditoria exata, autor não valida fecho, rejeição, isolamento cross-tenant e não-membro 404, inspeção/responsável alheios 422, READ_ONLY 403). E2E browser: inspeção reprovada → NCR pré-preenchida → contenção → causa → ação → bloqueio sem evidência → evidência → pronta; autor não vê "Validar e fechar".
- Produção (aprovada, 2026-12-03): `agoramoz-login-akz9k6j5q` → https://agoramoz-login.vercel.app. Smoke: INS-0001 reprovada, FAIL sem nota 422, hold point libertado pelo criador 403, NCR-0001 até READY_FOR_REINSPECTION, sem evidência 422, fecho pelo autor 403, outro tenant 404, home 200.

## AGZ-S6: BoQ e medições (§6.4, §6.14)
- Migração `0006_boq`. Dinheiro em `numeric` com moeda; JSON com strings decimais; aritmética só em SQL.
- Revisões do mapa: no máximo uma CURRENT e uma DRAFT por projeto. A aprovação cabe a um PM que não seja o autor. Não se pode reduzir uma quantidade abaixo do que já foi medido e aprovado.
- Medições:
  - Calculam anterior, período, acumulado e saldo.
  - Bloqueiam um acumulado superior ao contratado.
  - A retenção só se aplica se estiver configurada.
  - Impostos e adiantamentos ficam como NÃO DISPONÍVEL.
  - Quem mede não aprova.
- Testes: 65/65 no `test:server`, mais um e2e local no browser.
- Preview `agoramoz-login-farpq9ldb` (commit `d79ccc3`), smoke test na Vercel Sandbox com a base Neon real:
  - item 1234.5678 × 3.3333 = 4115.18
  - o autor não aprova (403)
  - o acumulado acima do contratado é bloqueado
  - retenção de 5 % = 16.67; líquido 316.66
  - outro tenant recebe 404
  - home 200
- Produção (aprovada pelo utilizador com "avance"): `agoramoz-login-b2q9t31t1`, READY, servida em https://agoramoz-login.vercel.app. Smoke test na Sandbox (2026-12-03) igual ao do preview: 4115.18, o autor não aprova (403), excesso bloqueado, retenção 16.67, líquido 316.66, aprovação APPROVED, outro tenant 404/404, home 200.

## AGZ-S7: Controlo de custos (§6.5)
- Migração `0007_costs`:
  - `change_orders`.
  - `cost_entries` para compromisso, realizado e pagamento. É append-only, com trigger; as correções fazem-se só por estorno.
  - `cost_forecasts`, também append-only.
- Fórmulas:
  - Orçamento original = primeira revisão aprovada do BoQ.
  - Orçamento atual = original + alterações aprovadas. As alterações pendentes não contam.
  - EAC = realizado + ETC.
  - Variação = atual − EAC.
  - Sem ETC registada, EAC e variação ficam NÃO DISPONÍVEL.
- Regras:
  - Moeda única: a do BoQ em vigor.
  - Impostos, retenções e adiantamentos ficam fora deste quadro.
  - Quem propõe uma ordem de alteração não a decide.
  - Só o PM faz lançamentos.
- Testes: 69/69 no `test:server`. O e2e local no browser mostrou EAC de 1 012 500,50 e variação de 86 874,50 MZN.
- Preview `agoramoz-login-2c1cdopxw` (commit `ffdc879`), smoke test na Sandbox com a base Neon real:
  - Sem BoQ, o orçamento aparece como NÃO DISPONÍVEL.
  - Uma alteração pendente não muda o orçamento: o atual continua 1000.00.
  - Decisão da alteração pelo autor: 403. Aprovação pelo PM: APPROVED.
  - Lançamento feito por quem não é PM: 403. Lançamento em USD: CURRENCY_MISMATCH.
  - O estorno gera -0.20; um segundo estorno do mesmo lançamento é recusado.
  - Valores: atual 1250.50, comprometido 600.00, realizado 400.10, pago 300.00, por pagar 100.10, EAC 1100.10, variação 150.40.
  - Outro tenant recebe 404 e 404. Home 200.
- Produção (aprovada pelo utilizador com "avance"): `agoramoz-login-bs5kukjtz`, READY, em https://agoramoz-login.vercel.app. O smoke test na Sandbox (2026-12-03) deu os mesmos resultados do preview: atual 1250.50, EAC 1100.10, variação 150.40, SoD 403, USD recusado, estorno -0.20, outro tenant 404, home 200.

## AGZ-S8: Cronograma (§6.3)
- Migração `0008_schedule`:
  - `activities` e `activity_links` (FS, SS, FF, SF, com lag de ±365 dias).
  - `schedule_baselines` e `baseline_activities`. Esta última é imutável por trigger.
- Cálculo (CPM em dias corridos; o calendário de trabalho fica NÃO DISPONÍVEL):
  - planned_*, folga total e caminho crítico;
  - baseline_* a partir do instantâneo aprovado;
  - forecast_* a partir da data de corte, usando as datas reais e o progresso aprovado;
  - variação de prazo em dias.
- Regras:
  - Dependências circulares são recusadas.
  - 100 % exige data de conclusão real.
  - As datas reais não podem estar no futuro nem ser inconsistentes entre si.
  - O progresso reportado é distinto do aprovado; quem reporta não aprova.
  - Uma baseline exige razão e a aprovação de outro PM.
- Testes: 74/74 no `test:server`, incluindo o motor CPM.
- E2E local no browser:
  - caminho crítico A → B → M;
  - ligação circular recusada;
  - variação de −10 dias;
  - progresso aprovado de 52,63 %.
- Preview `agoramoz-login-1i8mua6po` (commit `6d1703a`), smoke test na Sandbox com a base Neon real:
  - ciclo recusado (CIRCULAR_DEPENDENCY);
  - engenheiro não planeia (403);
  - o autor da baseline não a aprova (SoD); outro PM aprova (APPROVED);
  - 100 % sem conclusão é recusado;
  - o engenheiro não aprova progresso (403); o PM aprova;
  - baseline e previsão corretas, variação de −10 dias, progresso aprovado de 52.63, caminho crítico ABM;
  - outro tenant recebe 404 e 404;
  - home 200.
- Produção: PENDENTE (aguarda aprovação de Classe 3).

## Produção 2026-12-08: S8, mobile e conta demo
- Deploy de produção `agoramoz-login-q4z39l8e2` (READY), aprovado pelo utilizador. Inclui S8, correções de mobile e modo demo.
- Proteção Vercel: alterada de `all_except_custom_domains` para `preview` (aprovado). O domínio de produção é público; as pré-visualizações continuam protegidas.
- Conta de visitante: tenant isolado "Agoramoz Demo", dono `watchlist@demo.agoramoz.app` (login "Watchlist"). Seed executado via Vercel Sandbox: `{"DEMO-01":"ok","DEMO-02":"ok","login":true,"projects":2}`, sem erros. A listagem de projetos da conta devolve só os 2 projetos DEMO.
- Risco aberto: credenciais públicas; qualquer visitante pode alterar os dados DEMO desse tenant. Recomenda-se repor o seed periodicamente.

## Reposição diária da demo (2026-12-08)
- Deploy de produção `agoramoz-login-rgwe0l2sj` (READY), aprovado pelo utilizador. Inclui a migração `0009_membership_revocation` (aditiva) e o cron `0 1 * * *` UTC (03:00 Maputo).
- `CRON_SECRET` criado em produção como sensitive; o valor nunca foi exibido.
- Smoke: `/api/v1/health` responde 200 (a API arrancou depois da migração). `/api/v1/internal/demo-reset` sem segredo responde 404.
- Testes: 77/77, incluindo `demo.test.ts` (adversarial: sem segredo ou com segredo errado responde 404; outros tenants ficam intactos).
- Primeira execução disparada com `vercel crons run` às 18:05:02Z. Verificação via Sandbox: login Watchlist 200, 1 tenant ativo criado às 18:05:02Z, projetos [DEMO-01, DEMO-02], 79 eventos de auditoria. A Watchlist ficou só com o tenant novo, o que confirma que o antigo foi revogado.
