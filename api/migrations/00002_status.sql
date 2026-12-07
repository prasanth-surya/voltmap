-- Whether stations work: the evidence (signals) and the summary the
-- status engine computes from it. Driver reports add signals later.

-- +goose Up
-- One counter for every status change across all stations, so a client's
-- high-water mark works across stations.
CREATE SEQUENCE status_version_seq;

CREATE TABLE status_signals (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  station_id   uuid NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  kind         text NOT NULL
               CHECK (kind IN ('report', 'session', 'official', 'ocpi', 'checkin', 'verified', 'listing')),
  status       text NOT NULL CHECK (status IN ('working', 'free', 'occupied', 'broken')),
  source       text NOT NULL,                   -- ocm, osm, bee; user:<id> for reports
  note         text,
  observed_at  timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX status_signals_station_idx ON status_signals (station_id, observed_at DESC);

CREATE TABLE station_status (
  station_id     uuid PRIMARY KEY REFERENCES stations(id) ON DELETE CASCADE,
  summary        text NOT NULL DEFAULT 'unknown'
                 CHECK (summary IN ('likely_working', 'likely_free', 'likely_occupied', 'likely_broken', 'unknown')),
  confidence     real NOT NULL DEFAULT 0 CHECK (confidence BETWEEN 0 AND 1),
  last_known     text CHECK (last_known IN ('working', 'free', 'occupied', 'broken')),
  last_signal_at timestamptz,
  last_source    text,
  signal_count   int NOT NULL DEFAULT 0,
  computed_at    timestamptz NOT NULL DEFAULT now(),
  version        bigint NOT NULL DEFAULT nextval('status_version_seq')
);
CREATE INDEX station_status_summary_idx ON station_status (summary);
CREATE INDEX station_status_version_idx ON station_status (version);

-- +goose Down
DROP TABLE station_status;
DROP TABLE status_signals;
DROP SEQUENCE status_version_seq;
