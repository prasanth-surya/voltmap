// Package importer stores what a source fetched in source_records. Only
// new or changed records are written, and those are left for the
// canonicaliser with processed_at cleared. Every run is logged in
// ingestion_runs.
package importer

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/prasanth-surya/voltmap/api/internal/canon"
	"github.com/prasanth-surya/voltmap/api/internal/sources"
)

// Incremental runs ask for changes since the last good run minus this
// much, because sources round their timestamps.
const overlap = time.Hour

const batchSize = 1000

type Result struct {
	Seen    int // records the source returned
	New     int
	Changed int
	Skipped int // rejected by normalisation, such as a pin outside India
	Removed int // stored records deleted because they are now rejected
}

// Run fetches from src and stores the result. since is passed to the
// source; nil asks for everything.
func Run(ctx context.Context, db *pgxpool.Pool, src sources.Source, since *time.Time) (Result, error) {
	started := time.Now()
	var runID int64
	if err := db.QueryRow(ctx,
		`INSERT INTO ingestion_runs (source, started_at) VALUES ($1, $2) RETURNING id`,
		src.Name(), started,
	).Scan(&runID); err != nil {
		return Result{}, fmt.Errorf("start run: %w", err)
	}

	res, err := run(ctx, db, src, since, started)
	if ferr := finish(context.WithoutCancel(ctx), db, runID, res, err); ferr != nil && err == nil {
		err = ferr
	}
	return res, err
}

// Since returns the time to pass to Run for an incremental import, or nil
// if the source has never had a good run.
func Since(ctx context.Context, db *pgxpool.Pool, source string) (*time.Time, error) {
	var last *time.Time
	if err := db.QueryRow(ctx, `
		SELECT max(started_at) FROM ingestion_runs
		WHERE source = $1 AND finished_at IS NOT NULL AND error IS NULL`, source,
	).Scan(&last); err != nil {
		return nil, err
	}
	if last == nil {
		return nil, nil
	}
	t := last.Add(-overlap)
	return &t, nil
}

// ContentHash identifies a normalised record's content. The raw record is
// left out, so a source touching only its own metadata is not a change.
func ContentHash(s sources.RawStation) []byte {
	b, _ := json.Marshal(s) // a struct of plain fields cannot fail
	h := sha256.Sum256(b)
	return h[:]
}

func run(ctx context.Context, db *pgxpool.Pool, src sources.Source, since *time.Time, fetchedAt time.Time) (Result, error) {
	stations, err := src.Fetch(ctx, since)
	if err != nil {
		return Result{}, err
	}
	res := Result{Seen: len(stations)}

	kept := make([]sources.RawStation, 0, len(stations))
	var rejected []string
	for _, s := range stations {
		n, ok := canon.Normalise(s)
		if !ok {
			res.Skipped++
			rejected = append(rejected, s.ExternalID)
			continue
		}
		n.Raw = s.Raw
		kept = append(kept, n)
	}

	err = pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		for start := 0; start < len(kept); start += batchSize {
			chunk := kept[start:min(start+batchSize, len(kept))]
			if err := upsert(ctx, tx, chunk, fetchedAt, &res); err != nil {
				return err
			}
		}
		if len(rejected) > 0 {
			n, err := remove(ctx, tx, src.Name(), rejected)
			res.Removed = n
			return err
		}
		return nil
	})
	return res, err
}

// remove deletes stored records the source still sends but that now fail
// normalisation, for example after a stricter position check, along with
// their open review items and any station left with no records.
func remove(ctx context.Context, tx pgx.Tx, source string, externalIDs []string) (int, error) {
	rows, err := tx.Query(ctx, `
		DELETE FROM source_records WHERE source = $1 AND external_id = ANY($2)
		RETURNING id::text, station_id`, source, externalIDs)
	if err != nil {
		return 0, err
	}
	var ids []string
	var stations []pgtype.UUID
	for rows.Next() {
		var id string
		var station pgtype.UUID
		if err := rows.Scan(&id, &station); err != nil {
			rows.Close()
			return 0, err
		}
		ids = append(ids, id)
		if station.Valid {
			stations = append(stations, station)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil || len(ids) == 0 {
		return len(ids), err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM review_queue WHERE subject_id = ANY($1)`, ids); err != nil {
		return 0, err
	}
	// A separate statement: within one statement the deleted records would
	// still be visible to this check.
	if _, err := tx.Exec(ctx, `
		DELETE FROM stations s WHERE s.id = ANY($1)
		  AND NOT EXISTS (SELECT 1 FROM source_records r WHERE r.station_id = s.id)`, stations); err != nil {
		return 0, err
	}
	return len(ids), nil
}

// The WHERE clause skips unchanged rows, and RETURNING then gives no row.
// xmax is 0 only for a freshly inserted row.
const upsertSQL = `
INSERT INTO source_records
  (source, external_id, raw, normalised, lat, lon, name_norm, operator_norm,
   content_hash, fetched_at, source_updated_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
ON CONFLICT (source, external_id) DO UPDATE SET
  raw = EXCLUDED.raw,
  normalised = EXCLUDED.normalised,
  lat = EXCLUDED.lat,
  lon = EXCLUDED.lon,
  name_norm = EXCLUDED.name_norm,
  operator_norm = EXCLUDED.operator_norm,
  content_hash = EXCLUDED.content_hash,
  fetched_at = EXCLUDED.fetched_at,
  source_updated_at = EXCLUDED.source_updated_at,
  processed_at = NULL
WHERE source_records.content_hash <> EXCLUDED.content_hash
RETURNING xmax = 0`

func upsert(ctx context.Context, tx pgx.Tx, stations []sources.RawStation, fetchedAt time.Time, res *Result) error {
	b := &pgx.Batch{}
	for _, s := range stations {
		normalised, err := json.Marshal(s)
		if err != nil {
			return err
		}
		raw := s.Raw
		if len(raw) == 0 {
			raw = normalised
		}
		b.Queue(upsertSQL,
			s.Source, s.ExternalID, string(raw), string(normalised), s.Lat, s.Lon,
			canon.NameNorm(s.Name), canon.OperatorNorm(s.OperatorText),
			ContentHash(s), fetchedAt, s.SourceUpdated)
	}

	br := tx.SendBatch(ctx, b)
	for _, s := range stations {
		var inserted bool
		err := br.QueryRow().Scan(&inserted)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
		case err != nil:
			_ = br.Close()
			return fmt.Errorf("store %s/%s: %w", s.Source, s.ExternalID, err)
		case inserted:
			res.New++
		default:
			res.Changed++
		}
	}
	return br.Close()
}

func finish(ctx context.Context, db *pgxpool.Pool, runID int64, res Result, runErr error) error {
	var status *int
	var msg *string
	if runErr != nil {
		m := runErr.Error()
		msg = &m
		var he *sources.HTTPError
		if errors.As(runErr, &he) {
			status = &he.Status
		}
	}
	_, err := db.Exec(ctx, `
		UPDATE ingestion_runs
		SET finished_at = now(), records_seen = $2, records_new = $3,
		    records_changed = $4, http_status = $5, error = $6
		WHERE id = $1`,
		runID, res.Seen, res.New, res.Changed, status, msg)
	if err != nil {
		return fmt.Errorf("finish run: %w", err)
	}
	return nil
}
