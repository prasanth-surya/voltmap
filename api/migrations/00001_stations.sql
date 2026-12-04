-- Station data: operators, connector types, canonical stations and the raw
-- source records they are built from, plus the job queue that imports them.
-- Users, reports and status arrive in later migrations with their features.

-- +goose Up
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- +goose StatementBegin
CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END
$$;
-- +goose StatementEnd

CREATE TABLE operators (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug         text NOT NULL UNIQUE,              -- tata_power, statiq, ...
  name         text NOT NULL,
  website      text,
  app_url      text,
  ocpi_enabled boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE operator_aliases (
  alias       text PRIMARY KEY,                   -- lowercased, normalised
  operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE
);

CREATE TABLE connector_types (
  code       text PRIMARY KEY,                    -- ccs2, type2, bharat_dc001, ...
  name       text NOT NULL,
  current    text NOT NULL CHECK (current IN ('ac', 'dc', 'mixed', 'unknown')),
  sort_order int  NOT NULL
);

CREATE TABLE stations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug               text NOT NULL UNIQUE,        -- city-name-shortid, for URLs
  name               text NOT NULL,
  name_norm          text NOT NULL,               -- normalised name for matching
  operator_id        uuid REFERENCES operators(id),
  operator_text      text,                        -- raw operator when unmatched
  address            text,
  city               text,
  state              text,
  pincode            text,
  lat                double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lon                double precision NOT NULL CHECK (lon BETWEEN -180 AND 180),
  geom               geography(Point, 4326)
                     GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography) STORED,
  access             text NOT NULL DEFAULT 'unknown'
                     CHECK (access IN ('public', 'restricted', 'private', 'unknown')),
  opening_hours      text,                        -- OSM syntax where available
  fee_text           text,
  payment_text       text,
  amenities          text[] NOT NULL DEFAULT '{}',
  is_active          boolean NOT NULL DEFAULT true,
  merged_into        uuid REFERENCES stations(id) CHECK (merged_into <> id),
  quality            real NOT NULL DEFAULT 0 CHECK (quality BETWEEN 0 AND 1),
  source_count       int  NOT NULL DEFAULT 0,
  first_seen_at      timestamptz NOT NULL DEFAULT now(),
  last_source_update timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stations_geom_idx ON stations USING gist (geom);
CREATE INDEX stations_operator_idx ON stations (operator_id);
CREATE INDEX stations_city_idx ON stations (city);
CREATE INDEX stations_name_trgm_idx ON stations USING gin (name_norm gin_trgm_ops);
CREATE TRIGGER stations_updated BEFORE UPDATE ON stations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- One row per station per source, as fetched. Re-imports skip rows whose
-- content_hash has not changed.
CREATE TABLE source_records (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source            text NOT NULL,                -- ocm, osm, bee, delhi, community, ocpi:<slug>
  external_id       text NOT NULL,
  station_id        uuid REFERENCES stations(id) ON DELETE SET NULL,
  raw               jsonb NOT NULL,
  normalised        jsonb NOT NULL,
  lat               double precision,
  lon               double precision,
  geom              geography(Point, 4326)
                    GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography) STORED,
  name_norm         text,
  operator_norm     text,
  content_hash      bytea NOT NULL,
  fetched_at        timestamptz NOT NULL,
  source_updated_at timestamptz,
  match_score       real,
  match_method      text,                         -- exact_id, auto_high, auto_medium, manual, new
  processed_at      timestamptz,
  UNIQUE (source, external_id)
);
CREATE INDEX source_records_station_idx ON source_records (station_id);
CREATE INDEX source_records_geom_idx ON source_records USING gist (geom);
CREATE INDEX source_records_unprocessed_idx ON source_records (id) WHERE processed_at IS NULL;

-- Which source each canonical field came from.
CREATE TABLE station_field_sources (
  station_id uuid NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  field      text NOT NULL,                       -- name, address, lat_lon, opening_hours, ...
  source     text NOT NULL,
  set_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (station_id, field)
);

-- Pairs a moderator said are different stations, so the matcher stops asking.
CREATE TABLE station_never_match (
  station_a  uuid NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  station_b  uuid NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (station_a, station_b),
  CHECK (station_a < station_b)
);

CREATE TABLE connectors (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id uuid NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  type_code  text NOT NULL REFERENCES connector_types(code),
  power_kw   numeric(6, 1) CHECK (power_kw > 0),
  quantity   int  NOT NULL DEFAULT 1 CHECK (quantity > 0),
  current    text CHECK (current IN ('ac', 'dc', 'unknown')),
  evse_uid   text,                                -- from OCPI when known
  source     text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (station_id, type_code, power_kw)
);
CREATE INDEX connectors_station_idx ON connectors (station_id);
CREATE INDEX connectors_type_power_idx ON connectors (type_code, power_kw);

CREATE TABLE review_queue (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind         text NOT NULL,                     -- match_uncertain, report_flagged, ...
  subject_id   text NOT NULL,
  candidate_id text,
  score        real,
  payload      jsonb NOT NULL DEFAULT '{}',
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'rejected')),
  decided_by   uuid,                              -- references users once that table exists
  decided_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX review_queue_status_kind_idx ON review_queue (status, kind);
-- Re-running the canonicaliser must not open the same question twice.
CREATE UNIQUE INDEX review_queue_open_once_idx ON review_queue (kind, subject_id, candidate_id)
  NULLS NOT DISTINCT WHERE status = 'open';

CREATE TABLE ingestion_runs (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source          text NOT NULL,
  started_at      timestamptz NOT NULL,
  finished_at     timestamptz,
  records_seen    int,
  records_new     int,
  records_changed int,
  http_status     int,
  error           text
);
CREATE INDEX ingestion_runs_source_idx ON ingestion_runs (source, started_at DESC);

-- Postgres-backed job queue, claimed with FOR UPDATE SKIP LOCKED.
CREATE TABLE jobs (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind         text NOT NULL,
  payload      jsonb NOT NULL DEFAULT '{}',
  run_at       timestamptz NOT NULL DEFAULT now(),
  attempts     int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 5,
  locked_at    timestamptz,
  locked_by    text,
  done_at      timestamptz,
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_pending_idx ON jobs (run_at) WHERE done_at IS NULL;

CREATE TABLE scheduler_state (
  kind             text PRIMARY KEY,
  last_enqueued_at timestamptz
);

-- +goose Down
DROP TABLE scheduler_state, jobs, ingestion_runs, review_queue, connectors,
  station_never_match, station_field_sources, source_records, stations,
  connector_types, operator_aliases, operators;
DROP FUNCTION set_updated_at();
-- Extensions stay: the PostGIS image creates them before any migration runs.
