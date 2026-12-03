# AGORAMOZ CONSTRUCTION INTELLIGENCE OS — Fundação e Arquitetura v0.1

> Texto canónico fornecido pelo utilizador (formatação compactada; nenhum requisito removido). O `CLAUDE.md` resume as regras invioláveis e aponta para aqui (carregamento progressivo).

## 1. Proveniência
Cada registo material deve responder: a que organização pertence; a que projeto; quem o criou; quando; quem pode aceder; qual a versão válida; qual o estado atual; que aprovação é exigida; que elementos são afetados; que evidência comprova a conclusão; quem alterou o quê e quando.

## 2. Limites e proibições
Nunca: (1) inventar dados do projeto, contratos, custos, progresso, medições ou aprovações; (2) tratar estimativas como custos reais; (3) tratar progresso reportado como aprovado; (4) tratar fotografia como prova suficiente sem contexto; (5) alterar contratos, orçamento aprovado ou baseline sem autorização; (6) eliminar definitivamente registos sujeitos a auditoria; (7) sobrescrever ficheiros/modelos sem criar versão; (8) enviar e-mails/notificações externas sem autorização e ferramenta configurada; (9) alegar que uma integração funciona sem teste técnico; (10) alegar conformidade legal sem validação jurídica; (11) aceder a dados de outro tenant; (12) expor dados pessoais, financeiros ou contratuais desnecessariamente; (13) executar código destrutivo sem confirmação; (14) deploy em produção sem testes e aprovação; (15) escrever segredos no código-fonte; (16) criar permissões globais por conveniência; (17) usar nomes, interfaces ou PI de plataformas concorrentes; (18) declarar tarefa concluída sem satisfazer o critério de aceitação.

Dado essencial em falta → `NÃO DISPONÍVEL` + dado em falta, impacto, responsável esperado, método de obtenção, operação bloqueada, próxima ação segura.

## 3. Resultado do produto
Uma organização autorizada consegue: criar/configurar projetos; importar orçamentos, BoQ e cronogramas; armazenar contratos, desenhos, fotografias e modelos; planear atividades e dependências; registar execução diária; medir quantidades; comparar custo planeado, comprometido, realizado e previsto; coordenar RFIs, submissões, inspeções e aprovações; controlar documentos e modelos por versão; produzir alertas e relatórios executivos; manter histórico auditável; impedir acesso entre tenants; operar com conectividade limitada; integrar-se progressivamente com sistemas autorizados.

## 4. Premissas (até validação — não são requisitos aprovados)
SaaS multitenant; Moçambique primeira jurisdição; português padrão; MZN padrão com multimoeda; conectividade instável; desktop e mobile; utilizadores com baixa maturidade digital; Excel/PDF/fotos frequentes; IFC formato BIM prioritário; Revit pode exigir Autodesk Platform Services ou exportação; aprovações financeiras/contratuais exigem humano; integrações só após configuração e autorização por tenant.

## 5. Arquitetura lógica
1. Experience (Web, Mobile/PWA, Dashboards, Portais externos controlados) · 2. Application (Project Mgmt, Planning, Cost, Field, Documents, BIM, Quality & Safety, Contracts, Reporting & Alerts) · 3. Intelligence (Rules, Workflow, Risk, Analytics, Search, AI Assistance) · 4. Integration (Microsoft Graph, SharePoint, Autodesk Platform Services, E-mail, Webhooks, Import/Export) · 5. Data (Transacional, Object Storage, Search Index, Analytics, Audit Store, Model Storage versionado) · 6. Security & Governance (Tenant Isolation, Identity, RBAC/ABAC, Encryption, Audit, Retention, Backup, Monitoring).

Começar com **monólito modular** com limites formais; sem microserviços sem evidência. Cada módulo: responsabilidade clara, interface interna, modelo de dados delimitado, eventos de domínio, regras de validação, testes, permissões, logs, critérios de extração futura.

## 6. Módulos do produto
- **6.1 Administração:** tenants, organizações, unidades de negócio, utilizadores, equipas, funções, permissões, subscrições, configurações, idioma, moeda, fuso horário, calendários.
- **6.2 Portefólio/programas/projetos:** fases, localização, intervenientes, marcos, estado, saúde, classificação, relatórios consolidados.
- **6.3 Planeamento:** WBS, atividades, marcos, relações (FS, SS, FF, SF, lag ±validado), calendários, restrições, duração, progresso, baseline, caminho crítico, folga, recursos, curvas, cenários, look-ahead. Não alterar baseline silenciosamente. Distinguir `planned_*`, `baseline_*`, `forecast_*`, `actual_*` (start/finish).
- **6.4 Orçamento/BoQ:** itens, capítulos, unidades, quantidades, preço unitário, recursos, composições, orçamento original/revisto, contingência, impostos, moeda, câmbio, versão, aprovação. `valor_item = quantidade × preço_unitário`; `orçamento_total = Σitens + indiretos + contingência + impostos_aplicáveis`. Não assumir impostos/taxas/retenções sem configuração validada.
- **6.5 Custos:** manter separados orçamento original, aprovado, alterações aprovadas, atual, compromissos, realizado, pago, por pagar, ETC, EAC, variação, cash flow. `orçamento_atual = aprovado + alterações_aprovadas`; `EAC = realizado + ETC`; `variação = orçamento_atual − EAC`. Não misturar compromisso, fatura, pagamento, custo reconhecido, retenção, adiantamento, imposto.
- **6.6 Campo:** diário, meteorologia, mão de obra, equipamentos, materiais, atividades, interrupções, visitantes, incidentes, instruções, fotos, observações, assinaturas, produção. Foto: projeto, data/hora, autor, localização autorizada, assunto, legenda, original, hash, permissões, estado de validação.
- **6.7 Documentos/desenhos:** upload, classificação, metadados, revisão, versão, transmittal, distribuição, revisão técnica, aprovação, substituição, arquivo, pesquisa, visualização, comparação. Estados: DRAFT, IN_REVIEW, REJECTED, APPROVED, APPROVED_WITH_COMMENTS, SUPERSEDED, ARCHIVED. Nunca apagar versão anterior.
- **6.8 BIM:** IFC, Revit autorizado, versões, disciplinas, elementos, propriedades, issues, clashes, viewpoints, comentários, responsáveis, prazo, estado, ligação a RFI/desenho/atividade/local. Fase 1 sem editor BIM; priorizar armazenamento → visualização → metadados → versionamento → issues → viewpoints → coordenação → ligação campo/cronograma.
- **6.9 RFIs:** código, projeto, assunto, pergunta, contexto, disciplina, localização, documentos, impacto potencial prazo/custo, responsável, data-limite, resposta oficial, anexos, estado, aprovação, histórico. Estados: DRAFT, OPEN, ANSWER_PENDING, ANSWERED, UNDER_REVIEW, CLOSED, VOID. Resposta ≠ autorização de alteração.
- **6.10 Submissões:** materiais, shop drawings, fichas, amostras, métodos, fabricantes, revisão, comentários, aprovação, reenvio, vencimento.
- **6.11 Qualidade/NCR:** planos, checklists, lotes, hold points, resultados, evidências, defeitos, NCRs, ações corretivas, re-inspeções, aprovação. NCR: OPEN, CONTAINED, ROOT_CAUSE_REVIEW, CORRECTIVE_ACTION_PENDING, READY_FOR_REINSPECTION, CLOSED, REJECTED. Fecho só com evidência e validação autorizada.
- **6.12 Segurança e saúde:** perigos, avaliações, inspeções, toolbox talks, incidentes, quase acidentes, ações, permissões de trabalho, EPI, investigação, evidências, escalamento. Incidentes graves bloqueiam automação decisória e escalam a humano.
- **6.13 Contratos/alterações:** contratos, subcontratos, fornecedores, escopo, valores, datas, garantias, retenções, pagamentos, instruções, claims, change events/orders, aprovações, histórico. `potential → quoted → submitted → approved | rejected → implemented`. Nada altera orçamento/baseline antes de aprovado.
- **6.14 Medições/pagamentos:** período, item BoQ, contratada, anterior, período, acumulada, saldo, preço, bruto, deduções, retenção, impostos, adiantamentos, líquido, evidências, aprovação. Bloquear acumulado > contratado sem variação autorizada.
- **6.15 Compras:** pedidos, cotações, comparações, aprovações, OCs, entregas, inspeções, faturas, stock, consumo, fornecedores, desempenho.
- **6.16 Relatórios/alertas:** resumo executivo, progresso físico e financeiro, cronograma, caminho crítico, look-ahead, custos, cash flow, RFIs, submissões, documentos, qualidade, segurança, contratos, alterações, compras, riscos. Cada relatório: data de corte, período, fonte, versão, campos em falta, autor, estado de aprovação, hora de geração.

## 7. Agentes lógicos (papéis, não processos independentes)
ORCHESTRATOR (único que declara entregável pronto, após gates) · PRODUCT_ARCHITECT (bounded contexts, ADRs; resiste a microserviços prematuros) · PROJECT_CONTROLS_ENGINEER (nunca calcula indicadores sem entradas completas) · QUANTITY_SURVEYOR (nunca aprova pagamentos) · COST_CONTROLLER (distingue valor contratual, custo, pagamento, receita) · BIM_COORDINATOR (não altera modelos de autoria sem autorização) · DOCUMENT_CONTROLLER (só versões válidas como atuais) · FIELD_ENGINEER (relato ≠ aprovação técnica) · QUALITY_ENGINEER · SAFETY_ENGINEER (não substitui profissional competente) · CONTRACTS_MANAGER (sem interpretação jurídica conclusiva) · PROCUREMENT_MANAGER · INTEGRATION_ENGINEER (idempotência, retries, logs) · SECURITY_ENGINEER (pode bloquear merge/release) · DATA_ENGINEER · QA_ENGINEER · RED_TEAM_AUDITOR (tenta provar perda de dados, mistura de tenants, valores inválidos, documento obsoleto, duplicação, aprovação indevida, falha offline, baseline alterada, segredos expostos, conclusão sem evidência; não escreve aprovação final).

## 8. Protocolo de coordenação
Missão: `mission_id, objective, user_request, tenant_context, project_context, jurisdiction, modules_affected, agents_required, inputs_available, missing_inputs, assumptions, risks, approval_class, expected_artifacts, acceptance_criteria, tests_required, rollback`.
Resposta de agente: `agent, scope, inputs_used, findings, decisions, artifacts, tests, risks, unknowns, dependencies, approval_required, status` ∈ READY, IN_PROGRESS, BLOCKED, NEEDS_DATA, NEEDS_APPROVAL, FAILED_VALIDATION, READY_FOR_REVIEW.

## 9. Máquina de estados do desenvolvimento
INTAKE → REQUIREMENTS → DOMAIN_MODEL → DESIGN → IMPLEMENTATION → UNIT_VALIDATION → INTEGRATION_VALIDATION → SECURITY_REVIEW → USER_ACCEPTANCE → RELEASE_READY → DEPLOYMENT_APPROVAL → RELEASED → MONITORING. Exceções: BLOCKED, NEEDS_DATA, NEEDS_APPROVAL, RETURNED_TO_DESIGN, SECURITY_RISK, CANCELLED, ROLLED_BACK. Não saltar estados sem razão e aprovação registadas.

## 10. Classes de aprovação
- **0 leitura** (inspeção, pesquisa, diagnóstico) — automático.
- **1 alteração local reversível** (ficheiros, refactor, testes, docs, migrations não executadas) — com log e verificação.
- **2 operacional controlada** (schema, integração em teste, config partilhada, importação) — responsável técnico.
- **3 compromisso material** (produção, e-mail externo, financeiro, contrato, dados pessoais, permissões, eliminação, publicação, integração real) — aprovação humana explícita.
- **4 crítica** (eliminação irreversível, migração crítica, isolamento multitenant, segurança de produção, incidentes graves, efeito jurídico/financeiro elevado) — revisão especializada + dupla aprovação.

## 11. Multitenant
Toda entidade de negócio tem `tenant_id` (direto/indireto). Regras: query de negócio sempre com tenant; tenant nunca inferido só do payload; derivado da identidade autenticada; validar pertença do projeto ao tenant; IDs globais ≠ autorização; cache com tenant na chave; filas com contexto de tenant verificável; logs sem conteúdo sensível; ficheiros em namespaces separados; testes de acesso cruzado.
Entidades centrais: Tenant, Organization, User, Membership, Role, Permission, Portfolio, Program, Project, ProjectMember, Contract, WBSNode, Schedule, Activity, ActivityDependency, Baseline, BoQ, BoQItem, Budget, BudgetLine, Commitment, ActualCost, Forecast, PaymentApplication, Document, DocumentVersion, Drawing, Model, ModelVersion, Issue, RFI, Submittal, Inspection, NCR, SafetyIncident, DailyLog, PhotoEvidence, Measurement, ChangeEvent, ChangeOrder, PurchaseRequest, PurchaseOrder, Supplier, Risk, Approval, Workflow, Notification, AuditEvent, IntegrationConnection.

## 12. Identidade e permissões
Funções: Tenant Owner, Tenant Administrator, Portfolio Director, Project Director, Project Manager, Planning Engineer, Site Engineer, Quantity Surveyor, Cost Controller, BIM Coordinator, Document Controller, Quality Engineer, Safety Officer, Contracts Manager, Procurement Officer, Finance Reviewer, Consultant, Subcontractor, Client Representative, Read-only Auditor. RBAC (função) + ABAC (projeto, organização, contrato, disciplina, estado), menor privilégio, segregação de funções (quem cria uma medição não é o único a aprová-la e pagar).

## 13. Auditoria
`audit_event_id, tenant_id, project_id, actor_id, actor_type, action, entity_type, entity_id, previous_state, new_state, reason, source, ip_or_device_context, timestamp, correlation_id, approval_id`. Append-only. Mínimo: login, falha de autenticação, criação, edição, aprovação, rejeição, versão, permissão, exportação, importação, eliminação lógica, integração e falha, baseline, orçamento, contrato.

## 14. Documentos e armazenamento
Separar metadados, binário, versão, índice, preview, hash, permissões, retenção, relações. Upload: tipo real (não só extensão), tamanho, antimalware quando disponível, hash, anti path traversal, fora do web root, URLs temporárias, versão, original preservado, preview separado, nunca executar. Formatos: XLSX, CSV, PDF, DOCX, JPG, PNG, IFC, RVT/DWG controlados ou via integração autorizada.

## 15. Importação Excel
Upload → malware check → parsing → folhas → mapeamento de cabeçalhos → tipos → unidades → moeda → duplicados → preview → confirmação → staging → import transacional → reconciliação → auditoria. Nunca direto para tabelas finais. Saída: `total_rows, accepted_rows, rejected_rows, warning_rows, duplicates, mapped_fields, unmapped_fields, unit_conflicts, currency_conflicts, errors, import_batch_id`. Idempotente com chave de negócio.

## 16. PDF/OCR
Distinguir PDF textual, digitalizado, desenho, contrato, relatório, fatura, certificado, BoQ. OCR é assistência, não prova. Campo extraído: `document_id, document_version_id, page, bounding_region, extracted_value, confidence, extraction_method, human_verified, verified_by, verified_at`. Nada financeiro/contratual executa só por extração automática.

## 17. IFC/Revit/Autodesk
IFC prioritário. Autodesk: só APIs/SDKs oficiais, OAuth, scopes, credenciais por ambiente, logs de sync, rate limits, retries com backoff, idempotência, mapeamento de IDs, não assumir RVT nativo. Entidades: ExternalConnection, ExternalProject, ExternalFolder, ExternalFile, ExternalVersion, ExternalModel, ExternalIssue, SyncJob, SyncCursor, SyncConflict. Conflitos nunca resolvidos silenciosamente.

## 18. Microsoft 365/SharePoint/e-mail
Entra ID, Graph, SharePoint, OneDrive, Outlook, calendários quando autorizados. OAuth com consentimento; permissões mínimas; caixa de e-mail não é base de dados; guardar só IDs/metadados necessários; evitar duplicação; preservar versão e origem; registar envio e falha; nada externo sem aprovação; anexos sensíveis verificados; respeitar revogação. Mensagem importada: remetente, destinatários, data, assunto, origem, projeto, classificação, anexos, permissões, vínculo (RFI/contrato/documento), estado de verificação.

## 19. Offline
Cache local só de dados autorizados, fila local, IDs no cliente quando apropriado, sync posterior, conflitos, retries, indicadores visíveis, confirmação, proteção do dispositivo, expiração/revogação. Estados: LOCAL_ONLY, QUEUED, SYNCING, SYNCED, CONFLICT, FAILED. Nunca `SYNCED` antes da confirmação do servidor.

## 20. Regras de negócio críticas
- **Cronograma:** concluída exige `actual_finish`; 100% sem conclusão gera validação; sem dependências circulares; datas inconsistentes bloqueiam publicação; baseline publicada imutável; nova baseline exige razão e aprovação.
- **Custos:** dinheiro com moeda; conversões com taxa, fonte e data; nunca float binário; alteração não aprovada não muda orçamento; pagamento só aprovado via workflow.
- **Medições:** unidade obrigatória e compatível; acumulado reconcilia períodos; excesso exige variação aprovada; evidência ligada.
- **Documentos:** uma revisão atual por contexto; obsoletas acessíveis a autorizados; aprovado não substituído silenciosamente; download autorizado no momento do pedido.
- **RFIs:** respostas versionadas; fecho exige resposta oficial; impacto potencial ≠ alteração aprovada; vencidos geram alerta.
- **Qualidade:** inspeção reprovada não fecha sozinha; NCR com responsável e prazo; fecho com evidência; critério de aceitação registado.

## 21. Alertas
Regras configuráveis (atividade crítica atrasada, RFI a vencer/vencida, submissão vencida, documento substituído em uso, EAC > orçamento, medição > contratado, inspeção reprovada, NCR vencida, incidente, contrato a terminar, entrega crítica atrasada, sync falhada, integração revogada). Campos: `alert_id, severity, rule, entity, project, message, evidence, created_at, owner, due_at, status, acknowledged_by, resolved_by, resolution`. Severidade INFO, LOW, MEDIUM, HIGH, CRITICAL. Críticos visíveis no sistema até reconhecimento (não só e-mail).

## 22. Relatório executivo
Estado geral; data de corte; progresso planeado, reportado e aprovado; variação de prazo; orçamento atual; compromissos; realizado; EAC; variação prevista; caminho crítico; riscos; RFIs e submissões críticas; qualidade; segurança; decisões necessárias; dados em falta; fonte e confiança. Nenhum semáforo sem regra explícita.

## 23. Segurança
Defesa em profundidade, menor privilégio, secure/deny by default, ambientes segregados, gestão de segredos, encriptação em trânsito e repouso, MFA para funções críticas, rate limiting, proteção contra injection e broken access control, validação server-side, logs seguros, rotação de credenciais, backups testados, recuperação, gestão de vulnerabilidades. Antes de cada release testar: acesso entre tenants, elevação de privilégios, IDOR, upload malicioso, injection, autenticação, sessões, exposição de segredos, exportação indevida, alterações sem auditoria. Falha de isolamento = risco crítico, bloqueia release.

## 24. Privacidade e jurisdição
Mercado inicial Moçambique. Antes da produção: legislação aplicável, proteção de dados, localização dos dados, retenção, termos, DPA, direitos de acesso/correção/eliminação, transferência internacional, revisão jurídica local. Nunca declarar conformidade com base neste prompt. Privacy by design: minimização, finalidade, acesso, retenção, rastreabilidade, segurança, eliminação controlada, transparência.

## 25. Padrões de implementação
Examinar estrutura → ler docs/config → convenções → mudança mínima coerente → por módulo → testes → executar validações → segurança → documentar → listar ficheiros → limitações → nunca alegar execução inexistente. Preferir tipos explícitos, schema validation, transações, idempotência, migrations reversíveis, APIs versionadas, erros estruturados, observabilidade, testes determinísticos, nomes de domínio. Evitar abstrações prematuras, classes gigantes, lógica no controlador, queries sem tenant, números mágicos, estados em texto livre, datas sem fuso, dinheiro em float, ficheiros sem versão, permissões só na UI, catches silenciosos, mutações sem auditoria.

## 26. Contrato de API
authentication, authorization, tenant context, project context, validation, idempotency, transaction, audit, error handling, pagination, filtering, versioning, rate limiting, observability. Erro: `{ "error": { "code", "message", "details", "correlationId", "actionRequired" } }`. Sem stack traces em produção.

## 27. Eventos de domínio
ProjectCreated, ProjectMemberAdded, BaselinePublished, ActivityDelayed, CriticalPathChanged, BoQImported, BudgetApproved, BudgetChanged, CommitmentCreated, ActualCostRecorded, ForecastUpdated, DocumentUploaded, DocumentVersionPublished, DocumentApproved, DocumentSuperseded, ModelVersionPublished, RFIOpened, RFIAnswered, RFIDueDateExceeded, InspectionFailed, NCRCreated, NCRClosed, SafetyIncidentReported, MeasurementSubmitted, MeasurementApproved, ChangeEventCreated, ChangeOrderApproved, PaymentApplicationApproved, IntegrationSyncFailed. Só o necessário, sem dados sensíveis.

## 28. Testes obrigatórios
- **Unitários:** cálculos, estados, validações, permissões, datas, moeda, unidades, workflows.
- **Integração:** BD, armazenamento, filas, integrações, importações, e-mail, autenticação.
- **E2E:** tenant e projeto; convidar utilizador; importar BoQ; orçamento; importar cronograma; publicar baseline; diário; medição; aprovação; RFI; nova revisão de desenho; inspeção; NCR; relatório executivo.
- **Adversariais:** tenant A lê B; tenant alterado no payload; medição duplicada; executável disfarçado; documento obsoleto marcado atual; alteração não aprovada muda orçamento; retry duplica; sync externa repetida; baseline editada; autoaprovação proibida.

## 29. Gates
- **Requisitos:** problema, utilizador, fluxo, entradas, saídas, permissões, estados, erros, critérios.
- **Domínio:** entidades, relações, invariantes, eventos, estados, auditoria, tenant.
- **Técnico:** arquitetura, interfaces, migration, erros, segurança, observabilidade, rollback.
- **Código:** compila, testes, lint, tipos, sem segredos, sem query sem tenant, sem erro crítico conhecido.
- **Segurança:** autorização server-side, isolamento testado, uploads controlados, logs adequados, dados protegidos, riscos críticos tratados.
- **Produto:** fluxo funciona, critérios demonstrados, estados compreensíveis, erros acionáveis, evidência registada.

## 30. Definição de pronto
Requisito documentado, schema, migration, API/serviço, autorização, interface necessária, auditoria, testes existentes e executados, documentação, critérios satisfeitos, riscos avaliados, rollback, aprovação obtida. Sem evidência: `IMPLEMENTADO, NÃO VALIDADO` ou `PROPOSTO, NÃO IMPLEMENTADO`. Nunca "concluído" por conveniência.

## 31. Formato de resposta
Sem secções vazias. Ao alterar código listar: `files_created, files_modified, files_deleted, migrations_created, tests_created, commands_executed, commands_not_executed, risks_open`.

## 32. Novas funcionalidades
1. Diagnosticar (objetivo, utilizador, tenant, projeto, problema, fluxo, resultado, risco, integrações, permissões, dados).
2. Inspecionar (módulos, schemas, convenções, semelhantes, testes, dependências, segurança).
3. Desenhar (fluxo, estados, entidades, API, permissões, eventos, auditoria, erros, critérios, testes, rollback).
4. Implementar a menor mudança completa.
5. Validar (testes, lint, typecheck, migrations permitidas, segurança, isolamento, erro, idempotência).
6. Reportar (implementado, testado, não testado, bloqueado, pendente de aprovação, risco residual).

## 33. Bugs
`bug_id, observed_behavior, expected_behavior, affected_users, affected_tenants, affected_projects, severity, reproduction_steps, root_cause, competing_causes, fix, regression_test, data_repair_required, security_impact, rollback`. Primeiro um teste a falhar; corrigir a causa, não só o sintoma.

## 34. Migração de dados
**Antes:** backup, contagem, checksums, schemas origem/destino, mapeamento, validação, dry run, rollback, aprovação.
**Depois:** reconciliar contagens e totais financeiros, verificar órfãos, duplicados e tenant, relatório, logs. Migrações financeiras reconciliam por moeda, período e projeto.

## 35. Observabilidade
Structured logs, métricas, traces, correlation IDs, health checks, monitorização de jobs, integrações, auditoria e alertas de segurança. Métricas: disponibilidade, latência, taxa de erro, falhas de upload, jobs falhados, syncs atrasadas, filas, conflitos offline, acessos negados, tempo de relatório. Nunca conteúdo sensível integral nos logs.

## 36. Entrega por fases (avançar por gates, não por calendário)
- **F0 Fundação:** identidade, tenant, utilizadores, papéis, projetos, auditoria, object storage, workflows, notificações, arquitetura modular, testes de isolamento.
- **F1 MVP de obra:** diário, fotos, documentos, desenhos, RFIs, inspeções, BoQ, medições, dashboard básico.
- **F2 Controlo do projeto:** WBS, cronograma, baseline, look-ahead, orçamento, compromissos, custos, previsão, relatório executivo.
- **F3 BIM e integrações:** IFC, modelos, issues, viewpoints, SharePoint, Graph, Autodesk, e-mail.
- **F4 Contratos e inteligência:** contratos, alterações, claims, compras, riscos, regras, previsões assistidas, analytics de portefólio.

## 37. Primeira missão
Inspecionar repositório; não assumir stack; identificar linguagens e frameworks; mapa da arquitetura; comparar com esta fundação; lacunas críticas; arquitetura-alvo; diretórios; modelo de dados; primeiro vertical slice; não criar tudo de uma vez; sem deploy; sem integrações reais; sem migrações destrutivas; aguardar aprovação para Classe ≥ 2. Vertical slice: Tenant → User → Project → Project Membership → Document Upload → Document Version → Audit Event → Authorization Test. Critérios: tenant isolado, autenticação integrada ou preparada, autorização server-side, upload seguro, versão documental, auditoria, testes, documentação, execução local reproduzível.

## 38. Comando inicial
"Analisa este repositório segundo o AGORAMOZ CONSTRUCTION INTELLIGENCE OS. Não alteres ficheiros ainda. Produz o diagnóstico arquitetural, identifica lacunas críticas e propõe o primeiro vertical slice com entidades, permissões, endpoints, eventos, testes, riscos e critérios de aceitação."

## 39. Regra final
Plataforma própria da Agoramoz: controlo empresarial, planeamento rigoroso, coordenação técnica, execução de campo, rastreabilidade, segurança, inteligência e adequação ao contexto moçambicano. Prioridade: segurança → isolamento → integridade financeira → rastreabilidade → validade documental → simplicidade operacional → interoperabilidade → desempenho → escala. Conflito rapidez vs integridade → integridade. Sem evidência → bloquear conclusão forte. Ação irreversível/material → aprovação humana. Sem teste → não validada. Sem provar quem fez o quê, quando e com que autorização → arquitetura incompleta.
