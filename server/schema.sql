CREATE TABLE IF NOT EXISTS projects (
  id uuid PRIMARY KEY,
  seq bigserial UNIQUE,
  owner text NOT NULL,
  title text NOT NULL,
  prompt text NOT NULL,
  favorite boolean NOT NULL DEFAULT false,
  revision int NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  active_id uuid
);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS fork_request jsonb;
CREATE INDEX IF NOT EXISTS owner_updated ON projects(owner, updated_at DESC, seq DESC);

CREATE TABLE IF NOT EXISTS jobs (
  id uuid PRIMARY KEY,
  seq bigserial UNIQUE,
  project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('plan','build','edit')),
  base_id uuid,
  instruction text NOT NULL,
  selection text,
  plan text,
  status text NOT NULL CHECK (status IN ('running','complete','stopped','failed')),
  events jsonb NOT NULL,
  notes text NOT NULL DEFAULT '',
  created_at bigint NOT NULL,
  UNIQUE(project_id,id)
);
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS heartbeat_at bigint;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS blueprint jsonb;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS approval jsonb;
CREATE INDEX IF NOT EXISTS jobs_project ON jobs(project_id,seq);
CREATE UNIQUE INDEX IF NOT EXISTS single_running_job ON jobs(project_id) WHERE status='running';

CREATE TABLE IF NOT EXISTS versions (
  project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  id uuid PRIMARY KEY,
  number int NOT NULL CHECK(number > 0),
  files jsonb NOT NULL,
  notes text NOT NULL,
  created_at bigint NOT NULL,
  UNIQUE(project_id,number),
  UNIQUE(project_id,id),
  FOREIGN KEY (project_id,id) REFERENCES jobs(project_id,id)
);

ALTER TABLE versions ADD COLUMN IF NOT EXISTS scenario jsonb;
ALTER TABLE versions ADD COLUMN IF NOT EXISTS verification jsonb;
ALTER TABLE versions ADD COLUMN IF NOT EXISTS suggestions jsonb;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'projects'::regclass AND conname='project_active') THEN
    ALTER TABLE projects ADD CONSTRAINT project_active
      FOREIGN KEY (id,active_id) REFERENCES versions(project_id,id) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS app_data (
  project_id uuid PRIMARY KEY REFERENCES projects ON DELETE CASCADE,
  revision int NOT NULL DEFAULT 0,
  "values" jsonb NOT NULL DEFAULT '{}'
);

ALTER TABLE jobs ADD COLUMN IF NOT EXISTS architecture jsonb;
ALTER TABLE versions ADD COLUMN IF NOT EXISTS content_ai boolean NOT NULL DEFAULT false;

-- Keep replay protection and rate accounting independent of application data.
CREATE TABLE IF NOT EXISTS content_requests (
  id uuid PRIMARY KEY,
  owner text NOT NULL,
  project_id uuid NOT NULL,
  version_id uuid NOT NULL,
  revision int NOT NULL,
  job_seq bigint NOT NULL,
  created_at bigint NOT NULL,
  status text NOT NULL CHECK (status IN ('running','complete','failed','cancelled','timeout'))
);
CREATE UNIQUE INDEX IF NOT EXISTS single_content_slot ON content_requests(status) WHERE status='running';
CREATE INDEX IF NOT EXISTS content_owner_time ON content_requests(owner,created_at);
CREATE INDEX IF NOT EXISTS content_time ON content_requests(created_at);
