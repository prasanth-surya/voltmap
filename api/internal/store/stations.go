package store

import (
	"context"
	"errors"
	"regexp"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrNotFound = errors.New("not found")

type Store struct {
	db *pgxpool.Pool
}

func New(db *pgxpool.Pool) *Store { return &Store{db: db} }

type BBox struct {
	MinLon, MinLat, MaxLon, MaxLat float64
}

type StationFilter struct {
	BBox            BBox
	Types           []string // any connector of these types
	MinKW           float64  // any connector at least this powerful; with Types, the same connector
	Operator        string   // operator slug
	Access          string
	IncludeInactive bool
	Status          string // a station_status summary, such as likely_working
	Cursor          string // the next cursor from the previous page
	Limit           int
}

type NearFilter struct {
	Lat, Lon float64
	RadiusM  float64
	Types    []string
	MinKW    float64
	Limit    int
}

// OperatorRef has no slug when the operator is free text from a source.
type OperatorRef struct {
	Slug string `json:"slug,omitempty"`
	Name string `json:"name"`
}

type StationSummary struct {
	ID        string       `json:"id"`
	Slug      string       `json:"slug"`
	Name      string       `json:"name"`
	Operator  *OperatorRef `json:"operator"`
	City      string       `json:"city,omitempty"`
	Lat       float64      `json:"lat"`
	Lon       float64      `json:"lon"`
	Access    string       `json:"access"`
	Active    bool         `json:"active"`
	MaxKW     *float64     `json:"max_kw"`
	Types     []string     `json:"types"`
	Status    string       `json:"status"`     // likely_working, likely_broken or unknown
	LastKnown *string      `json:"last_known"` // the newest evidence's status
	DistanceM *float64     `json:"distance_m,omitempty"`
}

type Connector struct {
	ID       string   `json:"id"`
	Type     string   `json:"type"`
	PowerKW  *float64 `json:"power_kw"`
	Quantity int      `json:"quantity"`
	Current  string   `json:"current"`
}

type Station struct {
	ID         string       `json:"id"`
	Slug       string       `json:"slug"`
	Name       string       `json:"name"`
	Operator   *OperatorRef `json:"operator"`
	Address    string       `json:"address,omitempty"`
	City       string       `json:"city,omitempty"`
	State      string       `json:"state,omitempty"`
	Pincode    string       `json:"pincode,omitempty"`
	Lat        float64      `json:"lat"`
	Lon        float64      `json:"lon"`
	Access     string       `json:"access"`
	FeeText    string       `json:"fee_text,omitempty"`
	Active     bool         `json:"active"`
	Connectors []Connector  `json:"connectors"`
	Sources    []string     `json:"sources"`
	Quality    float64      `json:"quality"`
	UpdatedAt  time.Time    `json:"updated_at"`
	// When a source last changed what it says about the station.
	SourceUpdatedAt *time.Time    `json:"source_updated_at"`
	Status          StationStatus `json:"status"`
	Evidence        []Evidence    `json:"evidence"` // newest first
}

type StationStatus struct {
	Summary      string     `json:"summary"`
	Confidence   float64    `json:"confidence"`
	LastKnown    *string    `json:"last_known"`
	LastSignalAt *time.Time `json:"last_signal_at"`
	LastSource   *string    `json:"last_source"`
}

// Evidence is one signal behind a station's status.
type Evidence struct {
	Source     string    `json:"source"`
	Kind       string    `json:"kind"`
	Status     string    `json:"status"`
	Note       string    `json:"note,omitempty"`
	ObservedAt time.Time `json:"observed_at"`
}

// summaryColumns and summaryJoins are shared by the list and near queries.
const summaryColumns = `
	s.id::text, s.slug, s.name, coalesce(o.slug, ''), coalesce(o.name, s.operator_text, ''),
	coalesce(s.city, ''), s.lat, s.lon, s.access, s.is_active,
	(SELECT max(c.power_kw)::float8 FROM connectors c WHERE c.station_id = s.id),
	array(SELECT c.type_code FROM connectors c JOIN connector_types t ON t.code = c.type_code
	      WHERE c.station_id = s.id GROUP BY c.type_code, t.sort_order ORDER BY t.sort_order),
	coalesce(ss.summary, 'unknown'), ss.last_known`

const summaryJoins = `
	FROM stations s
	LEFT JOIN operators o ON o.id = s.operator_id
	LEFT JOIN station_status ss ON ss.station_id = s.id`

// connectorMatch is true when the station has one connector meeting both
// the type list ($types) and the minimum power ($min_kw).
const connectorMatch = `
	((cardinality(@types::text[]) = 0 AND @min_kw = 0) OR EXISTS (
	  SELECT 1 FROM connectors c WHERE c.station_id = s.id
	    AND (cardinality(@types::text[]) = 0 OR c.type_code = ANY(@types))
	    AND (@min_kw = 0 OR c.power_kw >= @min_kw)))`

// Stations lists stations inside a box, ordered by id. It returns the
// cursor for the next page, or "" on the last page.
func (s *Store) Stations(ctx context.Context, f StationFilter) ([]StationSummary, string, error) {
	limit := f.Limit
	if limit <= 0 {
		limit = 1000
	}
	args := pgx.NamedArgs{
		"min_lon": f.BBox.MinLon, "min_lat": f.BBox.MinLat,
		"max_lon": f.BBox.MaxLon, "max_lat": f.BBox.MaxLat,
		"types": nonNil(f.Types), "min_kw": f.MinKW,
		"operator": f.Operator, "access": f.Access, "status": f.Status,
		"inactive": f.IncludeInactive, "cursor": f.Cursor, "limit": limit + 1,
	}
	rows, err := s.db.Query(ctx, `SELECT`+summaryColumns+summaryJoins+`
		WHERE s.merged_into IS NULL
		  AND s.lat BETWEEN @min_lat AND @max_lat AND s.lon BETWEEN @min_lon AND @max_lon
		  AND (@inactive OR s.is_active)
		  AND (@operator = '' OR o.slug = @operator)
		  AND (@access = '' OR s.access = @access)
		  AND (@status = '' OR coalesce(ss.summary, 'unknown') = @status)
		  AND (@cursor = '' OR s.id > @cursor::uuid)
		  AND`+connectorMatch+`
		ORDER BY s.id
		LIMIT @limit`, args)
	if err != nil {
		return nil, "", err
	}
	out, err := pgx.CollectRows(rows, scanSummary)
	if err != nil {
		return nil, "", err
	}
	next := ""
	if len(out) > limit {
		out = out[:limit]
		next = out[limit-1].ID
	}
	return out, next, nil
}

// StationsNear lists active stations within a radius, nearest first.
func (s *Store) StationsNear(ctx context.Context, f NearFilter) ([]StationSummary, error) {
	args := pgx.NamedArgs{
		"lat": f.Lat, "lon": f.Lon, "radius": f.RadiusM,
		"types": nonNil(f.Types), "min_kw": f.MinKW, "limit": f.Limit,
	}
	rows, err := s.db.Query(ctx, `
		WITH here AS (SELECT ST_SetSRID(ST_MakePoint(@lon, @lat), 4326)::geography AS g)
		SELECT`+summaryColumns+`, ST_Distance(s.geom, here.g)`+summaryJoins+`, here
		WHERE s.merged_into IS NULL AND s.is_active
		  AND ST_DWithin(s.geom, here.g, @radius)
		  AND`+connectorMatch+`
		ORDER BY s.geom <-> here.g
		LIMIT @limit`, args)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (StationSummary, error) {
		var st StationSummary
		var d float64
		err := row.Scan(append(summaryDest(&st), &d)...)
		st.DistanceM = &d
		return st, err
	})
}

var uuidRe = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// Station returns one station by id or slug.
func (s *Store) Station(ctx context.Context, idOrSlug string) (Station, error) {
	where := `s.slug = $1`
	if uuidRe.MatchString(idOrSlug) {
		where = `s.id = $1::uuid`
	}
	var st Station
	var opSlug, opName string
	err := s.db.QueryRow(ctx, `
		SELECT s.id::text, s.slug, s.name, coalesce(o.slug, ''), coalesce(o.name, s.operator_text, ''),
		       coalesce(s.address, ''), coalesce(s.city, ''), coalesce(s.state, ''), coalesce(s.pincode, ''),
		       s.lat, s.lon, s.access, coalesce(s.fee_text, ''), s.is_active, s.quality, s.updated_at,
		       s.last_source_update,
		       array(SELECT DISTINCT r.source FROM source_records r WHERE r.station_id = s.id ORDER BY 1),
		       coalesce(ss.summary, 'unknown'), coalesce(ss.confidence, 0), ss.last_known, ss.last_signal_at, ss.last_source
		FROM stations s
		LEFT JOIN operators o ON o.id = s.operator_id
		LEFT JOIN station_status ss ON ss.station_id = s.id
		WHERE s.merged_into IS NULL AND `+where, idOrSlug,
	).Scan(&st.ID, &st.Slug, &st.Name, &opSlug, &opName,
		&st.Address, &st.City, &st.State, &st.Pincode,
		&st.Lat, &st.Lon, &st.Access, &st.FeeText, &st.Active, &st.Quality, &st.UpdatedAt,
		&st.SourceUpdatedAt, &st.Sources,
		&st.Status.Summary, &st.Status.Confidence, &st.Status.LastKnown, &st.Status.LastSignalAt, &st.Status.LastSource)
	if errors.Is(err, pgx.ErrNoRows) {
		return Station{}, ErrNotFound
	}
	if err != nil {
		return Station{}, err
	}
	st.Operator = operatorRef(opSlug, opName)

	rows, err := s.db.Query(ctx, `
		SELECT c.id::text, c.type_code, c.power_kw::float8, c.quantity, coalesce(c.current, 'unknown')
		FROM connectors c JOIN connector_types t ON t.code = c.type_code
		WHERE c.station_id = $1
		ORDER BY t.sort_order, c.power_kw DESC NULLS LAST`, st.ID)
	if err != nil {
		return Station{}, err
	}
	st.Connectors, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (Connector, error) {
		var c Connector
		err := row.Scan(&c.ID, &c.Type, &c.PowerKW, &c.Quantity, &c.Current)
		return c, err
	})
	if err != nil {
		return Station{}, err
	}

	rows, err = s.db.Query(ctx, `
		SELECT source, kind, status, coalesce(note, ''), observed_at
		FROM status_signals WHERE station_id = $1
		ORDER BY observed_at DESC LIMIT 20`, st.ID)
	if err != nil {
		return Station{}, err
	}
	st.Evidence, err = pgx.CollectRows(rows, pgx.RowToStructByPos[Evidence])
	return st, err
}

func summaryDest(st *StationSummary) []any {
	st.Operator = &OperatorRef{}
	return []any{&st.ID, &st.Slug, &st.Name, &st.Operator.Slug, &st.Operator.Name,
		&st.City, &st.Lat, &st.Lon, &st.Access, &st.Active, &st.MaxKW, &st.Types,
		&st.Status, &st.LastKnown}
}

func scanSummary(row pgx.CollectableRow) (StationSummary, error) {
	var st StationSummary
	if err := row.Scan(summaryDest(&st)...); err != nil {
		return st, err
	}
	st.Operator = operatorRef(st.Operator.Slug, st.Operator.Name)
	return st, nil
}

func operatorRef(slug, name string) *OperatorRef {
	if name == "" {
		return nil
	}
	return &OperatorRef{Slug: slug, Name: name}
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}
