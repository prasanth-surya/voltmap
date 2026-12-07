package status

import (
	"context"
	"math"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type SweepResult struct {
	Stations int
	Changed  int // stations whose summary moved, so their version went up
	Counts   map[string]int
}

const sweepBatch = 1000

// Sweep recomputes station_status from status_signals. Evidence fades with
// time, so this runs on a schedule even when no signal is new. With ids
// given, only those stations are swept.
func Sweep(ctx context.Context, db *pgxpool.Pool, now time.Time, only ...string) (SweepResult, error) {
	if only == nil {
		only = []string{} // a nil slice is sent as NULL, which matches nothing
	}
	rows, err := db.Query(ctx, `
		SELECT s.id::text, g.kind, g.status, g.source, g.observed_at
		FROM stations s LEFT JOIN status_signals g ON g.station_id = s.id
		WHERE s.merged_into IS NULL AND (cardinality($1::text[]) = 0 OR s.id::text = ANY($1))
		ORDER BY s.id`, only)
	if err != nil {
		return SweepResult{}, err
	}
	signals := map[string][]Signal{}
	var order []string
	for rows.Next() {
		var id string
		var kind, st, source *string
		var at *time.Time
		if err := rows.Scan(&id, &kind, &st, &source, &at); err != nil {
			rows.Close()
			return SweepResult{}, err
		}
		if _, seen := signals[id]; !seen {
			order = append(order, id)
			signals[id] = nil
		}
		if kind != nil {
			signals[id] = append(signals[id], Signal{Kind: *kind, Status: *st, Source: *source, ObservedAt: *at})
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return SweepResult{}, err
	}

	res := SweepResult{Stations: len(order), Counts: map[string]int{}}
	err = pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		for start := 0; start < len(order); start += sweepBatch {
			ids := order[start:min(start+sweepBatch, len(order))]
			b := &pgx.Batch{}
			for _, id := range ids {
				sum := Evaluate(signals[id], now)
				res.Counts[sum.Summary]++
				b.Queue(upsertSQL, id, sum.Summary, math.Round(sum.Confidence*100)/100,
					nullable(sum.LastKnown), sum.LastSignalAt, nullable(sum.LastSource), sum.SignalCount, sum.LastConfirmedAt)
			}
			br := tx.SendBatch(ctx, b)
			for range ids {
				tag, err := br.Exec()
				if err != nil {
					_ = br.Close()
					return err
				}
				res.Changed += int(tag.RowsAffected())
			}
			if err := br.Close(); err != nil {
				return err
			}
		}
		return nil
	})
	return res, err
}

// A row is written only when something a reader would notice changed: the
// summary, the newest evidence, the last confirmation, or confidence by a
// tenth. Each write takes
// a new version. The station may have been merged away meanwhile, hence
// the EXISTS.
const upsertSQL = `
INSERT INTO station_status (station_id, summary, confidence, last_known, last_signal_at, last_source, signal_count, last_confirmed_at)
SELECT $1, $2, $3, $4, $5, $6, $7, $8
WHERE EXISTS (SELECT 1 FROM stations WHERE id = $1)
ON CONFLICT (station_id) DO UPDATE SET
  summary = EXCLUDED.summary,
  confidence = EXCLUDED.confidence,
  last_known = EXCLUDED.last_known,
  last_signal_at = EXCLUDED.last_signal_at,
  last_source = EXCLUDED.last_source,
  signal_count = EXCLUDED.signal_count,
  last_confirmed_at = EXCLUDED.last_confirmed_at,
  computed_at = now(),
  version = nextval('status_version_seq')
WHERE station_status.summary IS DISTINCT FROM EXCLUDED.summary
   OR round(station_status.confidence::numeric, 1) IS DISTINCT FROM round(EXCLUDED.confidence::numeric, 1)
   OR station_status.last_known IS DISTINCT FROM EXCLUDED.last_known
   OR station_status.last_signal_at IS DISTINCT FROM EXCLUDED.last_signal_at
   OR station_status.signal_count IS DISTINCT FROM EXCLUDED.signal_count
   OR station_status.last_confirmed_at IS DISTINCT FROM EXCLUDED.last_confirmed_at`

func nullable(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
