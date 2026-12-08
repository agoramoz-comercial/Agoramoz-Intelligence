// Ordered, immutable migrations. Never edit an applied migration — add a new one.
export const MIGRATIONS: { id: string; sql: string }[] = [
  { id: '0001_init', sql: `-- Agoramoz OS — Vertical Slice 0. Every business table carries tenant_id.
CREATE TABLE tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(name) BETWEEN 2 AND 200),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (position('@' in email) > 1),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  user_id uuid NOT NULL REFERENCES users(id),
  role text NOT NULL CHECK (role IN ('TENANT_OWNER','TENANT_ADMIN','MEMBER','AUDITOR')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);

CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9-]{1,31}$'),
  name text NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code),
  UNIQUE (id, tenant_id)
);

CREATE TABLE project_members (
  tenant_id uuid NOT NULL,
  project_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('PROJECT_MANAGER','DOCUMENT_CONTROLLER','CONTRIBUTOR','READ_ONLY')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id),
  FOREIGN KEY (project_id, tenant_id) REFERENCES projects(id, tenant_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES memberships(tenant_id, user_id)
);

CREATE TABLE documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  project_id uuid NOT NULL,
  code text NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN
    ('DRAFT','IN_REVIEW','REJECTED','APPROVED','APPROVED_WITH_COMMENTS','SUPERSEDED','ARCHIVED')),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, code),
  UNIQUE (id, tenant_id),
  FOREIGN KEY (project_id, tenant_id) REFERENCES projects(id, tenant_id)
);

CREATE TABLE document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  document_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision >= 1),
  filename text NOT NULL,
  mime text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  sha256 char(64) NOT NULL,
  storage_key text NOT NULL,
  status text NOT NULL CHECK (status IN ('CURRENT','SUPERSEDED')),
  reason text,
  uploaded_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, revision),
  FOREIGN KEY (document_id, tenant_id) REFERENCES documents(id, tenant_id)
);
-- Exactly one current revision per document (§20 Documentos).
CREATE UNIQUE INDEX one_current_version ON document_versions (document_id) WHERE status = 'CURRENT';

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  project_id uuid,
  actor_id uuid,
  actor_type text NOT NULL DEFAULT 'USER',
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  previous_state jsonb,
  new_state jsonb,
  reason text,
  source text NOT NULL DEFAULT 'api',
  correlation_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_tenant_time ON audit_events (tenant_id, created_at DESC);

-- Append-only audit (§13).
CREATE FUNCTION audit_events_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END $$;
CREATE TRIGGER audit_no_update BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION audit_events_immutable();
` },
  { id: '0002_auth', sql: `-- AGZ-S1: password credentials (scrypt). NULL = no local password (e.g. future OIDC-only user).
ALTER TABLE users ADD COLUMN password_hash text;
ALTER TABLE users ADD COLUMN password_updated_at timestamptz;
` },
  { id: '0003_rfis', sql: `-- AGZ-S3: RFIs (§6.9). Responses are append-only; a response is NOT a change authorization.
CREATE TABLE rfis (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  project_id uuid NOT NULL,
  number integer NOT NULL CHECK (number > 0),
  subject text NOT NULL,
  question text NOT NULL,
  discipline text,
  location text,
  impact_schedule boolean NOT NULL DEFAULT false,
  impact_cost boolean NOT NULL DEFAULT false,
  due_at timestamptz,
  assignee_id uuid,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN
    ('DRAFT','OPEN','ANSWER_PENDING','ANSWERED','UNDER_REVIEW','CLOSED','VOID')),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, number),
  UNIQUE (id, tenant_id),
  FOREIGN KEY (project_id, tenant_id) REFERENCES projects(id, tenant_id),
  FOREIGN KEY (tenant_id, assignee_id) REFERENCES memberships(tenant_id, user_id)
);
CREATE INDEX rfis_project ON rfis (tenant_id, project_id, status);

CREATE TABLE rfi_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  rfi_id uuid NOT NULL,
  body text NOT NULL,
  official boolean NOT NULL DEFAULT false,
  author_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (rfi_id, tenant_id) REFERENCES rfis(id, tenant_id)
);
CREATE FUNCTION rfi_responses_immutable() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'rfi_responses is append-only'; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER rfi_responses_no_change BEFORE UPDATE OR DELETE ON rfi_responses
  FOR EACH ROW EXECUTE FUNCTION rfi_responses_immutable();
` },
  { id: '0004_field', sql: `-- AGZ-S4: daily site log (§6.6) and append-only attachments (photos/files) for logs and RFIs.
CREATE TABLE daily_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  project_id uuid NOT NULL,
  log_date date NOT NULL,
  timezone text NOT NULL,
  weather text,
  workers integer CHECK (workers >= 0),
  equipment text,
  activities text,
  interruptions text,
  incidents text,
  observations text,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','SUBMITTED','APPROVED','RETURNED')),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, log_date),
  UNIQUE (id, tenant_id),
  FOREIGN KEY (project_id, tenant_id) REFERENCES projects(id, tenant_id)
);

CREATE TABLE attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  project_id uuid NOT NULL,
  entity_type text NOT NULL CHECK (entity_type IN ('DAILY_LOG','RFI')),
  entity_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('PHOTO','FILE')),
  filename text NOT NULL,
  mime text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  sha256 text NOT NULL,
  storage_key text NOT NULL UNIQUE,
  caption text,
  taken_at timestamptz,
  validation_status text NOT NULL DEFAULT 'UNVALIDATED' CHECK (validation_status IN ('UNVALIDATED','VALIDATED','REJECTED')),
  uploaded_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, tenant_id) REFERENCES projects(id, tenant_id)
);
CREATE INDEX attachments_entity ON attachments (tenant_id, entity_type, entity_id);
CREATE FUNCTION attachments_no_delete() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'attachments are append-only'; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER attachments_immutable BEFORE DELETE ON attachments FOR EACH ROW EXECUTE FUNCTION attachments_no_delete();
` },
  { id: '0005_quality', sql: `-- AGZ-S5: quality inspections (checklists, hold points) and NCRs (§6.11).
CREATE TABLE inspections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  project_id uuid NOT NULL,
  number integer NOT NULL CHECK (number > 0),
  title text NOT NULL,
  location text,
  discipline text,
  hold_point boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','PASSED','FAILED')),
  created_by uuid NOT NULL REFERENCES users(id),
  completed_by uuid REFERENCES users(id),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, number),
  UNIQUE (id, tenant_id),
  FOREIGN KEY (project_id, tenant_id) REFERENCES projects(id, tenant_id)
);
CREATE TABLE inspection_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  inspection_id uuid NOT NULL,
  position integer NOT NULL,
  description text NOT NULL,
  result text NOT NULL DEFAULT 'PENDING' CHECK (result IN ('PENDING','PASS','FAIL','NA')),
  note text,
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz,
  UNIQUE (inspection_id, position),
  FOREIGN KEY (inspection_id, tenant_id) REFERENCES inspections(id, tenant_id)
);
CREATE TABLE ncrs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  project_id uuid NOT NULL,
  number integer NOT NULL CHECK (number > 0),
  title text NOT NULL,
  description text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('MINOR','MAJOR','CRITICAL')),
  inspection_id uuid,
  root_cause text,
  corrective_action text,
  assignee_id uuid,
  due_at timestamptz,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN
    ('OPEN','CONTAINED','ROOT_CAUSE_REVIEW','CORRECTIVE_ACTION_PENDING','READY_FOR_REINSPECTION','CLOSED','REJECTED')),
  created_by uuid NOT NULL REFERENCES users(id),
  closed_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, number),
  UNIQUE (id, tenant_id),
  FOREIGN KEY (project_id, tenant_id) REFERENCES projects(id, tenant_id),
  FOREIGN KEY (inspection_id, tenant_id) REFERENCES inspections(id, tenant_id),
  FOREIGN KEY (tenant_id, assignee_id) REFERENCES memberships(tenant_id, user_id)
);
ALTER TABLE attachments DROP CONSTRAINT attachments_entity_type_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_entity_type_check CHECK (entity_type IN ('DAILY_LOG','RFI','INSPECTION','NCR'));
` },
  { id: '0006_boq', sql: `-- AGZ-S6: versioned BoQ (§6.4) and measurements (§6.14). Money is numeric (never float) and always with currency.
CREATE TABLE boq_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  project_id uuid NOT NULL REFERENCES projects(id),
  version_no int NOT NULL,
  currency char(3) NOT NULL CHECK (currency IN ('MZN','USD','EUR','ZAR')),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','CURRENT','SUPERSEDED')),
  notes text,
  created_by uuid NOT NULL REFERENCES users(id),
  approved_by uuid REFERENCES users(id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, version_no)
);
CREATE UNIQUE INDEX boq_one_current ON boq_versions(project_id) WHERE status = 'CURRENT';
CREATE UNIQUE INDEX boq_one_draft ON boq_versions(project_id) WHERE status = 'DRAFT';
CREATE TABLE boq_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  version_id uuid NOT NULL REFERENCES boq_versions(id),
  chapter text NOT NULL,
  code text NOT NULL,
  description text NOT NULL,
  unit text NOT NULL,
  quantity numeric(18,4) NOT NULL CHECK (quantity >= 0),
  unit_price numeric(18,4) NOT NULL CHECK (unit_price >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (version_id, code)
);
CREATE TABLE measurements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  project_id uuid NOT NULL REFERENCES projects(id),
  version_id uuid NOT NULL REFERENCES boq_versions(id),
  number int NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL CHECK (period_end >= period_start),
  timezone text NOT NULL,
  retention_pct numeric(5,2) CHECK (retention_pct >= 0 AND retention_pct <= 100),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','SUBMITTED','APPROVED','RETURNED')),
  created_by uuid NOT NULL REFERENCES users(id),
  approved_by uuid REFERENCES users(id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, number)
);
CREATE TABLE measurement_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  measurement_id uuid NOT NULL REFERENCES measurements(id),
  item_id uuid NOT NULL REFERENCES boq_items(id),
  quantity numeric(18,4) NOT NULL CHECK (quantity >= 0),
  note text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (measurement_id, item_id)
);
` },
  { id: '0007_costs', sql: `-- AGZ-S7: cost control (§6.5). Ledger is append-only; corrections are reversals. Money numeric + currency.
CREATE TABLE change_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  project_id uuid NOT NULL REFERENCES projects(id),
  number int NOT NULL,
  title text NOT NULL,
  justification text NOT NULL,
  amount numeric(20,2) NOT NULL,
  currency char(3) NOT NULL,
  status text NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('SUBMITTED','APPROVED','REJECTED')),
  decision_reason text,
  created_by uuid NOT NULL REFERENCES users(id),
  decided_by uuid REFERENCES users(id),
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, number)
);
CREATE TABLE cost_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  project_id uuid NOT NULL REFERENCES projects(id),
  kind text NOT NULL CHECK (kind IN ('COMMITMENT','ACTUAL','PAYMENT')),
  amount numeric(20,2) NOT NULL,
  currency char(3) NOT NULL,
  entry_date date NOT NULL,
  timezone text NOT NULL,
  counterparty text,
  reference text,
  description text NOT NULL,
  boq_code text,
  reverses_id uuid REFERENCES cost_entries(id),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX cost_entries_one_reversal ON cost_entries(reverses_id) WHERE reverses_id IS NOT NULL;
CREATE TABLE cost_forecasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  project_id uuid NOT NULL REFERENCES projects(id),
  etc numeric(20,2) NOT NULL CHECK (etc >= 0),
  currency char(3) NOT NULL,
  basis text NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION cost_append_only() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER cost_entries_no_change BEFORE UPDATE OR DELETE ON cost_entries FOR EACH ROW EXECUTE FUNCTION cost_append_only();
CREATE TRIGGER cost_forecasts_no_change BEFORE UPDATE OR DELETE ON cost_forecasts FOR EACH ROW EXECUTE FUNCTION cost_append_only();
` },
  { id: '0008_schedule', sql: `-- AGZ-S8: schedule (§6.3). Calendar days. Baselines are immutable snapshots; a new one needs reason + independent approval.
CREATE TABLE activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  project_id uuid NOT NULL REFERENCES projects(id),
  code text NOT NULL,
  name text NOT NULL,
  wbs text,
  duration_days int NOT NULL CHECK (duration_days >= 0 AND duration_days <= 3650),
  planned_start date,
  actual_start date,
  actual_finish date,
  reported_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (reported_pct BETWEEN 0 AND 100),
  reported_by uuid REFERENCES users(id),
  reported_at timestamptz,
  report_status text NOT NULL DEFAULT 'NONE' CHECK (report_status IN ('NONE','REPORTED','APPROVED','RETURNED')),
  approved_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (approved_pct BETWEEN 0 AND 100),
  approved_by uuid REFERENCES users(id),
  approved_at timestamptz,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, code),
  CHECK (actual_finish IS NULL OR (actual_start IS NOT NULL AND actual_finish >= actual_start))
);
CREATE TABLE activity_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  project_id uuid NOT NULL REFERENCES projects(id),
  pred_id uuid NOT NULL REFERENCES activities(id),
  succ_id uuid NOT NULL REFERENCES activities(id),
  type text NOT NULL CHECK (type IN ('FS','SS','FF','SF')),
  lag_days int NOT NULL DEFAULT 0 CHECK (lag_days BETWEEN -365 AND 365),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pred_id, succ_id),
  CHECK (pred_id <> succ_id)
);
CREATE TABLE schedule_baselines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  project_id uuid NOT NULL REFERENCES projects(id),
  number int NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'PROPOSED' CHECK (status IN ('PROPOSED','APPROVED','REJECTED')),
  project_start date NOT NULL,
  project_finish date NOT NULL,
  decision_reason text,
  created_by uuid NOT NULL REFERENCES users(id),
  decided_by uuid REFERENCES users(id),
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, number)
);
CREATE TABLE baseline_activities (
  baseline_id uuid NOT NULL REFERENCES schedule_baselines(id),
  tenant_id uuid NOT NULL,
  activity_id uuid NOT NULL REFERENCES activities(id),
  code text NOT NULL,
  duration_days int NOT NULL,
  start_date date NOT NULL,
  finish_date date NOT NULL,
  PRIMARY KEY (baseline_id, activity_id)
);
CREATE FUNCTION baseline_immutable() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'baseline_activities is immutable'; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER baseline_activities_no_change BEFORE UPDATE OR DELETE ON baseline_activities FOR EACH ROW EXECUTE FUNCTION baseline_immutable();
` },
  { id: '0009_membership_revocation', sql: `
-- A membership is revoked, never deleted (audit trail stays intact).
ALTER TABLE memberships ADD COLUMN revoked_at timestamptz;
` },
]
