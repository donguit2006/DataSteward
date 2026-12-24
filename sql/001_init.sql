-- Schema khoi tao cho DataSteward (PostgreSQL 16)
BEGIN;

CREATE SCHEMA raw;
CREATE SCHEMA staging;   -- dbt quan ly
CREATE SCHEMA mart;      -- dbt quan ly
CREATE SCHEMA ops;
CREATE SCHEMA eval;

-- ---------- ops: van hanh ----------
CREATE TABLE ops.load_history (
    load_id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source_table   text        NOT NULL,
    file_name      text        NOT NULL,
    checksum       text        NOT NULL,
    business_date  date        NOT NULL,
    row_count      integer     NOT NULL DEFAULT 0 CHECK (row_count >= 0),
    status         text        NOT NULL CHECK (status IN ('success','skipped','failed','replaced')),
    -- replaced: tung thanh cong, da bi lan nap sau thay va khong con dong nao trong raw
    error          text,  -- ly do file khong dung duoc; NULL khi nap xong hoac file da nap roi
    loaded_at      timestamptz NOT NULL DEFAULT now(),
    dagster_run_id text
);
-- Khong dat UNIQUE tren checksum: can mo phong loader loi nap trung.
CREATE INDEX load_history_lookup ON ops.load_history (source_table, checksum);

-- ---------- raw: giu nguyen du lieu goc ----------
CREATE TABLE raw.customers (
    load_id bigint  NOT NULL REFERENCES ops.load_history,
    row_num integer NOT NULL,
    data    jsonb   NOT NULL,
    PRIMARY KEY (load_id, row_num)
);
CREATE TABLE raw.products    (LIKE raw.customers INCLUDING ALL);
CREATE TABLE raw.orders      (LIKE raw.customers INCLUDING ALL);
CREATE TABLE raw.order_items (LIKE raw.customers INCLUDING ALL);
CREATE TABLE raw.payments    (LIKE raw.customers INCLUDING ALL);
ALTER TABLE raw.products    ADD FOREIGN KEY (load_id) REFERENCES ops.load_history;
ALTER TABLE raw.orders      ADD FOREIGN KEY (load_id) REFERENCES ops.load_history;
ALTER TABLE raw.order_items ADD FOREIGN KEY (load_id) REFERENCES ops.load_history;
ALTER TABLE raw.payments    ADD FOREIGN KEY (load_id) REFERENCES ops.load_history;

CREATE TABLE ops.schema_snapshot (
    load_id     bigint NOT NULL REFERENCES ops.load_history,
    column_name text   NOT NULL,
    data_type   text   NOT NULL CHECK (data_type IN ('integer','numeric','date','timestamp','text','empty')),
    position    integer NOT NULL,
    PRIMARY KEY (load_id, column_name)
);

CREATE TABLE ops.check_result (
    check_id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    run_id         text        NOT NULL,
    business_date  date        NOT NULL,
    check_name     text        NOT NULL,
    table_name     text        NOT NULL,
    passed         boolean     NOT NULL,
    observed_value numeric,
    expected       text,
    details        jsonb       NOT NULL DEFAULT '{}',
    created_at     timestamptz NOT NULL DEFAULT now(),
    UNIQUE (run_id, check_name, table_name)
);

CREATE TABLE ops.incident (
    incident_id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    business_date date        NOT NULL UNIQUE,
    title         text        NOT NULL,
    status        text        NOT NULL DEFAULT 'open'
                  CHECK (status IN ('open','investigating','awaiting_review','confirmed','rejected',
                                    'resolved')),
    created_at    timestamptz NOT NULL DEFAULT now(),
    resolved_at   timestamptz,
    resolution_note text,  -- ly do nguoi dung tu dong; NULL khi buoc kiem tra tu dong dong
    CONSTRAINT incident_resolved_check CHECK ((status = 'resolved') = (resolved_at IS NOT NULL))
);

CREATE TABLE ops.incident_check (
    incident_id bigint NOT NULL REFERENCES ops.incident ON DELETE CASCADE,
    check_id    bigint NOT NULL REFERENCES ops.check_result ON DELETE CASCADE,
    PRIMARY KEY (incident_id, check_id)
);

CREATE TABLE ops.investigation (
    investigation_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    incident_id      bigint      NOT NULL REFERENCES ops.incident ON DELETE CASCADE,
    status           text        NOT NULL CHECK (status IN ('running','done','failed')),
    model            text        NOT NULL,
    prompt_version   text        NOT NULL,
    root_cause_type  text CHECK (root_cause_type IN
        ('duplicate_load','missing_data','schema_change','unit_error','orphan_key',
         'not_an_error','inconclusive')),
    root_cause_table text,
    confidence       text CHECK (confidence IN ('low','medium','high')),
    summary          text,
    evidence         jsonb,
    suggested_fix    text,
    input_tokens     integer NOT NULL DEFAULT 0,
    output_tokens    integer NOT NULL DEFAULT 0,
    cache_read_tokens integer NOT NULL DEFAULT 0,  -- phan cua input_tokens doc tu cache
    error            text,
    started_at       timestamptz NOT NULL DEFAULT now(),
    finished_at      timestamptz
);
-- Moi su co chi co mot lan dieu tra dang chay
CREATE UNIQUE INDEX one_running_investigation
    ON ops.investigation (incident_id) WHERE status = 'running';

CREATE TABLE ops.agent_step (
    investigation_id bigint  NOT NULL REFERENCES ops.investigation ON DELETE CASCADE,
    step_no          integer NOT NULL,
    hypothesis       text,
    tool_name        text    NOT NULL,
    tool_args        jsonb   NOT NULL DEFAULT '{}',
    tool_result      jsonb,
    error            text,
    duration_ms      integer,
    created_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (investigation_id, step_no)
);

CREATE TABLE ops.review (
    investigation_id bigint PRIMARY KEY REFERENCES ops.investigation ON DELETE CASCADE,
    verdict          text NOT NULL CHECK (verdict IN ('confirmed','rejected')),
    note             text,
    reviewed_at      timestamptz NOT NULL DEFAULT now()
);

-- ---------- eval: dap an va ket qua danh gia ----------
CREATE TABLE eval.scenario (
    scenario_id      text PRIMARY KEY,
    fault_type       text    NOT NULL,
    root_cause_table text,             -- NULL khi dap an la not_an_error
    seed             integer NOT NULL,
    params           jsonb   NOT NULL DEFAULT '{}',
    is_holdout       boolean NOT NULL DEFAULT false,
    suite            text    NOT NULL DEFAULT 'main'  -- main | hard, bao cao rieng
);

CREATE TABLE eval.run (
    run_id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    method         text        NOT NULL CHECK (method IN ('agent','rules','llm_single','playbook')),
    model          text,
    prompt_version text,
    created_at     timestamptz NOT NULL DEFAULT now()
);

-- Ket qua duoc sao chep vao day vi database van hanh duoc reset giua cac kich ban
CREATE TABLE eval.result (
    run_id          bigint  NOT NULL REFERENCES eval.run ON DELETE CASCADE,
    scenario_id     text    NOT NULL REFERENCES eval.scenario,
    attempt         integer NOT NULL DEFAULT 1,  -- lan chay lap thu may
    predicted_type  text,
    predicted_table text,
    type_correct    boolean NOT NULL,
    table_correct   boolean NOT NULL,
    steps           integer NOT NULL DEFAULT 0,
    tokens          integer NOT NULL DEFAULT 0,
    cache_read_tokens integer NOT NULL DEFAULT 0,  -- da nam trong tokens
    duration_ms     integer,
    trace           jsonb,
    PRIMARY KEY (run_id, scenario_id, attempt)
);

-- ---------- quyen chi doc cho agent ----------
-- Tao user dang nhap tu bien moi truong roi GRANT datasteward_agent_ro cho user do.
-- Role thuoc ca cum PostgreSQL, khong rieng database nao: database test dung chung cum
-- se gap role da ton tai, nen chi tao khi chua co.
DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'datasteward_agent_ro') THEN
        CREATE ROLE datasteward_agent_ro NOLOGIN;
    END IF;
END $$;
GRANT USAGE ON SCHEMA raw, staging, mart, ops TO datasteward_agent_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA raw TO datasteward_agent_ro;
GRANT SELECT ON ops.load_history, ops.schema_snapshot, ops.check_result TO datasteward_agent_ro;
-- Ap dung cho bang do user chay file nay tao ra sau nay (dbt phai dung cung user)
ALTER DEFAULT PRIVILEGES IN SCHEMA staging, mart GRANT SELECT ON TABLES TO datasteward_agent_ro;

COMMIT;
