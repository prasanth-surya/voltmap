-- Drivers' reports of whether a charger worked. There are no accounts:
-- device is an HMAC of a random id the browser keeps, and network an HMAC
-- of the address a report came from, cleared after two days. Both exist
-- only to count one device once and to rate-limit.

-- +goose Up
CREATE TABLE reports (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  station_id   uuid NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  outcome      text NOT NULL CHECK (outcome IN ('working', 'broken')),
  problem      text CHECK (problem IN ('offline', 'payment', 'damaged', 'other')),
  device       bytea NOT NULL,
  network      bytea,
  created_at   timestamptz NOT NULL DEFAULT now(),
  withdrawn_at timestamptz,
  CHECK (problem IS NULL OR outcome = 'broken')
);
CREATE INDEX reports_station_device_idx ON reports (station_id, device, created_at DESC);
CREATE INDEX reports_device_idx ON reports (device, created_at);
CREATE INDEX reports_network_idx ON reports (network, created_at) WHERE network IS NOT NULL;

-- +goose Down
DROP TABLE reports;
