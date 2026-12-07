package canon

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/prasanth-surya/voltmap/api/internal/sources"
)

type Result struct {
	Processed int // source records looked at
	Created   int // new stations
	Matched   int // records joined to an existing station
	Updated   int // records already on a station that changed
	Review    int // review items opened
}

const canonBatch = 500

// Canonicalise turns unprocessed source records into stations: it matches
// each record to a nearby station or creates one, then rebuilds the
// station from all its records. With sources given, only records from
// those sources are processed.
func Canonicalise(ctx context.Context, db *pgxpool.Pool, only ...string) (Result, error) {
	c, err := newCanonicaliser(ctx, db)
	if err != nil {
		return Result{}, err
	}
	var res Result
	for {
		recs, err := unprocessed(ctx, db, only)
		if err != nil {
			return res, err
		}
		if len(recs) == 0 {
			return res, nil
		}
		for _, r := range recs {
			if err := pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
				return c.process(ctx, tx, r, &res)
			}); err != nil {
				return res, fmt.Errorf("source record %d: %w", r.id, err)
			}
		}
	}
}

type canonicaliser struct {
	aliases     map[string]string // alias to operator slug
	operatorIDs map[string]string // operator slug to id
	hosts       map[string]bool   // slugs of site owners, see Operator.Host
	names       map[string]string // operator slug to its own name
}

func newCanonicaliser(ctx context.Context, db *pgxpool.Pool) (*canonicaliser, error) {
	c := &canonicaliser{aliases: map[string]string{}, operatorIDs: map[string]string{}, hosts: map[string]bool{}, names: map[string]string{}}
	ops, err := LoadOperators()
	if err != nil {
		return nil, err
	}
	for _, o := range ops {
		c.hosts[o.Slug] = o.Host
		c.names[o.Slug] = o.Name
	}
	rows, err := db.Query(ctx, `
		SELECT o.slug, o.id::text, coalesce(a.alias, '')
		FROM operators o LEFT JOIN operator_aliases a ON a.operator_id = o.id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var slug, id, alias string
		if err := rows.Scan(&slug, &id, &alias); err != nil {
			return nil, err
		}
		c.operatorIDs[slug] = id
		if alias != "" {
			c.aliases[alias] = slug
		}
	}
	return c, rows.Err()
}

type record struct {
	id        int64
	stationID *string
	station   sources.RawStation
}

func unprocessed(ctx context.Context, db *pgxpool.Pool, only []string) ([]record, error) {
	if only == nil {
		only = []string{} // a nil slice is sent as NULL, which matches nothing
	}
	rows, err := db.Query(ctx, `
		SELECT id, station_id::text, normalised FROM source_records
		WHERE processed_at IS NULL AND (cardinality($1::text[]) = 0 OR source = ANY($1))
		ORDER BY id LIMIT $2`, only, canonBatch)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []record
	for rows.Next() {
		var r record
		var normalised []byte
		if err := rows.Scan(&r.id, &r.stationID, &normalised); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(normalised, &r.station); err != nil {
			return nil, fmt.Errorf("source record %d: %w", r.id, err)
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (c *canonicaliser) process(ctx context.Context, tx pgx.Tx, r record, res *Result) error {
	res.Processed++
	if r.stationID != nil {
		res.Updated++
		if _, err := tx.Exec(ctx, `UPDATE source_records SET processed_at = now() WHERE id = $1`, r.id); err != nil {
			return err
		}
		return c.rebuild(ctx, tx, *r.stationID)
	}

	best, err := c.bestCandidate(ctx, tx, r)
	if err != nil {
		return err
	}
	decision := New
	var score *float64
	if best != nil {
		s := Score(best.Candidate)
		score = &s
		decision = DecideCandidate(best.Candidate)
	}

	var stationID, method string
	switch decision {
	case Match, MatchNeedsReview:
		stationID, method = best.stationID, "auto_high"
		if decision == MatchNeedsReview {
			method = "auto_medium"
		}
		res.Matched++
	default:
		if stationID, err = c.create(ctx, tx, r.station); err != nil {
			return err
		}
		method = "new"
		res.Created++
	}

	if _, err := tx.Exec(ctx, `
		UPDATE source_records
		SET station_id = $2, processed_at = now(), match_score = $3, match_method = $4
		WHERE id = $1`, r.id, stationID, score, method); err != nil {
		return err
	}
	if err := c.rebuild(ctx, tx, stationID); err != nil {
		return err
	}

	if decision == MatchNeedsReview || decision == NewNeedsReview {
		action := "merged"
		if decision == NewNeedsReview {
			action = "kept_apart"
		}
		opened, err := openReview(ctx, tx, r.id, best, *score, action)
		if err != nil {
			return err
		}
		if opened {
			res.Review++
		}
	}
	return nil
}

type candidate struct {
	Candidate
	stationID string
}

// bestCandidate returns the highest-scoring station near the record, or
// nil if there is none. Stations that already have a record from the same
// source are skipped: one source never lists a station twice.
func (c *canonicaliser) bestCandidate(ctx context.Context, tx pgx.Tx, r record) (*candidate, error) {
	rows, err := tx.Query(ctx, `
		SELECT s.id::text, ST_Distance(s.geom, r.geom), similarity(s.name_norm, coalesce(r.name_norm, '')),
		       coalesce(o.slug, ''),
		       array(SELECT DISTINCT c.type_code FROM connectors c WHERE c.station_id = s.id)
		FROM source_records r
		JOIN stations s ON ST_DWithin(s.geom, r.geom, $2)
		LEFT JOIN operators o ON o.id = s.operator_id
		WHERE r.id = $1 AND s.merged_into IS NULL
		  AND NOT EXISTS (
		    SELECT 1 FROM source_records x WHERE x.station_id = s.id AND x.source = r.source)
		ORDER BY 2
		LIMIT 10`, r.id, MatchRadiusM)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	own := Candidate{OperatorA: c.matchOperator(ResolveOperator(r.station.OperatorText, c.aliases))}
	for _, conn := range r.station.Connectors {
		own.TypesA = append(own.TypesA, conn.TypeCode)
	}
	var best *candidate
	bestScore := -1.0
	for rows.Next() {
		cand := candidate{Candidate: own}
		if err := rows.Scan(&cand.stationID, &cand.DistM, &cand.NameSim, &cand.OperatorB, &cand.TypesB); err != nil {
			return nil, err
		}
		cand.OperatorB = c.matchOperator(cand.OperatorB)
		if s := Score(cand.Candidate); s > bestScore {
			bestScore, best = s, &cand
		}
	}
	return best, rows.Err()
}

// matchOperator is the operator as matching sees it: a host counts as
// unknown, so it neither confirms nor contradicts a candidate.
func (c *canonicaliser) matchOperator(slug string) string {
	if c.hosts[slug] {
		return ""
	}
	return slug
}

func (c *canonicaliser) create(ctx context.Context, tx pgx.Tx, s sources.RawStation) (string, error) {
	m := Merge([]sources.RawStation{s}, c.aliases)
	name := m.DisplayName(c.names[m.OperatorSlug])
	// The slug adds the city itself, so it is built from the bare name.
	slugName := m.Name
	if slugName == "" {
		slugName = m.OperatorText
	}
	var suffix [3]byte
	_, _ = rand.Read(suffix[:])
	var id string
	err := tx.QueryRow(ctx, `
		INSERT INTO stations (slug, name, name_norm, lat, lon)
		VALUES ($1, $2, $3, $4, $5) RETURNING id::text`,
		StationSlug(m.City, slugName, hex.EncodeToString(suffix[:])), name, NameNorm(name), m.Lat, m.Lon,
	).Scan(&id)
	return id, err
}

// rebuild recomputes a station from every source record linked to it.
func (c *canonicaliser) rebuild(ctx context.Context, tx pgx.Tx, stationID string) error {
	rows, err := tx.Query(ctx, `SELECT normalised FROM source_records WHERE station_id = $1`, stationID)
	if err != nil {
		return err
	}
	recs, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (sources.RawStation, error) {
		var b []byte
		var s sources.RawStation
		if err := row.Scan(&b); err != nil {
			return s, err
		}
		return s, json.Unmarshal(b, &s)
	})
	if err != nil {
		return err
	}
	m := Merge(recs, c.aliases)
	name := m.DisplayName(c.names[m.OperatorSlug])

	var operatorID *string
	if id, ok := c.operatorIDs[m.OperatorSlug]; ok {
		operatorID = &id
	}

	b := &pgx.Batch{}
	b.Queue(`
		UPDATE stations SET
		  name = $2, name_norm = $3, operator_id = $4, operator_text = $5,
		  address = $6, city = $7, state = $8, pincode = $9, lat = $10, lon = $11,
		  access = $12, fee_text = $13, is_active = $14, quality = $15,
		  source_count = $16, last_source_update = $17
		WHERE id = $1`,
		stationID, name, NameNorm(name), operatorID, nullable(m.OperatorText),
		nullable(m.Address), nullable(m.City), nullable(m.State), nullable(m.Pincode), m.Lat, m.Lon,
		m.Access, nullable(m.FeeText), m.Active, m.Quality,
		m.SourceCount, m.LastUpdate)

	codes := make([]string, len(m.Connectors))
	powers := make([]*float64, len(m.Connectors))
	for i, conn := range m.Connectors {
		codes[i], powers[i] = conn.TypeCode, conn.PowerKW
	}
	b.Queue(`
		DELETE FROM connectors c WHERE c.station_id = $1 AND NOT EXISTS (
		  SELECT 1 FROM unnest($2::text[], $3::numeric[]) AS n(code, kw)
		  WHERE n.code = c.type_code AND n.kw IS NOT DISTINCT FROM c.power_kw)`,
		stationID, codes, powers)
	for _, conn := range m.Connectors {
		current := conn.Current
		if current == "" {
			current = "unknown"
		}
		b.Queue(`
			INSERT INTO connectors (station_id, type_code, power_kw, quantity, current, source)
			VALUES ($1, $2, $3, $4, $5, $6)
			ON CONFLICT (station_id, type_code, power_kw) DO UPDATE
			SET quantity = EXCLUDED.quantity, current = EXCLUDED.current, source = EXCLUDED.source`,
			stationID, conn.TypeCode, conn.PowerKW, conn.Quantity, current, conn.Source)
	}

	fields := make([]string, 0, len(m.FieldSources))
	for field, source := range m.FieldSources {
		fields = append(fields, field)
		b.Queue(`
			INSERT INTO station_field_sources (station_id, field, source) VALUES ($1, $2, $3)
			ON CONFLICT (station_id, field) DO UPDATE SET source = EXCLUDED.source, set_at = now()
			WHERE station_field_sources.source <> EXCLUDED.source`,
			stationID, field, source)
	}
	b.Queue(`DELETE FROM station_field_sources WHERE station_id = $1 AND field <> ALL($2::text[])`,
		stationID, fields)

	// Source evidence is replaced wholesale; drivers' reports are left alone.
	b.Queue(`DELETE FROM status_signals WHERE station_id = $1 AND kind IN ('listing', 'verified', 'checkin')`, stationID)
	for _, r := range recs {
		for _, e := range r.Evidence {
			b.Queue(`
				INSERT INTO status_signals (station_id, kind, status, source, note, observed_at)
				VALUES ($1, $2, $3, $4, $5, $6)`,
				stationID, e.Kind, e.Status, r.Source, nullable(e.Note), e.ObservedAt)
		}
	}

	return tx.SendBatch(ctx, b).Close()
}

func nullable(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
