-- When someone last saw each station work, so the map can show how old
-- its confirmation is. The status sweep fills it.

-- +goose Up
ALTER TABLE station_status ADD COLUMN last_confirmed_at timestamptz;

-- +goose Down
ALTER TABLE station_status DROP COLUMN last_confirmed_at;
