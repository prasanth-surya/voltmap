package canon

import (
	"math"
	"slices"
	"strings"
	"time"

	"github.com/prasanth-surya/voltmap/api/internal/sources"
)

// Merged is a station built from every source record that describes it.
type Merged struct {
	Name         string
	OperatorText string
	OperatorSlug string // "" when the operator text matches no alias
	Address      string
	City         string
	State        string
	Pincode      string
	Lat, Lon     float64
	Access       string
	FeeText      string
	Active       bool
	Connectors   []MergedConnector
	Quality      float64
	SourceCount  int
	LastUpdate   *time.Time

	FieldSources map[string]string // field name to the source it came from
}

type MergedConnector struct {
	sources.RawConnector
	Source string
}

// rank orders sources for field precedence; lower wins.
func rank(source string) int {
	switch {
	case source == "manual":
		return 0
	case strings.HasPrefix(source, "ocpi:"):
		return 1
	}
	switch source {
	case "delhi":
		return 2
	case "ocm":
		return 3
	case "bee":
		return 4
	case "osm":
		return 5
	case "community":
		return 6
	}
	return 7
}

// Merge builds a station from its source records. Each field comes from
// the highest-precedence record that has a value; among records from the
// same source the newer wins. aliases maps normalised operator text to an
// operator slug.
func Merge(records []sources.RawStation, aliases map[string]string) Merged {
	recs := slices.Clone(records)
	slices.SortStableFunc(recs, func(a, b sources.RawStation) int {
		if d := rank(a.Source) - rank(b.Source); d != 0 {
			return d
		}
		return newerFirst(a.SourceUpdated, b.SourceUpdated)
	})

	m := Merged{Access: sources.AccessUnknown, FieldSources: map[string]string{}}
	pick := func(field string, dst *string, get func(sources.RawStation) string) {
		for _, r := range recs {
			if v := get(r); v != "" {
				*dst = v
				m.FieldSources[field] = r.Source
				return
			}
		}
	}
	pick("name", &m.Name, func(r sources.RawStation) string { return r.Name })
	pick("address", &m.Address, func(r sources.RawStation) string { return r.Address })
	pick("city", &m.City, func(r sources.RawStation) string { return r.City })
	pick("state", &m.State, func(r sources.RawStation) string { return r.State })
	pick("pincode", &m.Pincode, func(r sources.RawStation) string { return r.Pincode })
	pick("fee_text", &m.FeeText, func(r sources.RawStation) string { return r.FeeText })
	pick("access", &m.Access, func(r sources.RawStation) string {
		if r.Access == sources.AccessUnknown {
			return ""
		}
		return r.Access
	})
	m.mergeOperator(recs, aliases)

	if len(recs) > 0 {
		m.Lat, m.Lon = recs[0].Lat, recs[0].Lon
		m.FieldSources["lat_lon"] = recs[0].Source
	}

	seen := map[string]bool{}
	for _, r := range recs {
		m.Active = m.Active || r.Active
		if !seen[r.Source] {
			seen[r.Source] = true
			m.SourceCount++
		}
		if r.SourceUpdated != nil && (m.LastUpdate == nil || r.SourceUpdated.After(*m.LastUpdate)) {
			m.LastUpdate = r.SourceUpdated
		}
	}

	m.mergeConnectors(recs)
	m.Quality = m.quality(recs)
	return m
}

// An operator that resolves to a known network beats free text from a
// higher-precedence source, which is often the site owner.
func (m *Merged) mergeOperator(recs []sources.RawStation, aliases map[string]string) {
	for _, r := range recs {
		if slug := ResolveOperator(r.OperatorText, aliases); slug != "" {
			m.OperatorText, m.OperatorSlug = r.OperatorText, slug
			m.FieldSources["operator"] = r.Source
			return
		}
	}
	for _, r := range recs {
		if r.OperatorText != "" {
			m.OperatorText = r.OperatorText
			m.FieldSources["operator"] = r.Source
			break
		}
	}
	if m.OperatorText != "" {
		return
	}
	// Many listings leave the operator out but start the name with it:
	// "Tata Power Charging Station".
	for _, r := range recs {
		if slug := ResolveOperator(r.Name, aliases); slug != "" {
			m.OperatorSlug = slug
			m.FieldSources["operator"] = r.Source
			return
		}
	}
}

// Connectors are unioned by type and power. When sources disagree on how
// many there are, the larger count is kept.
func (m *Merged) mergeConnectors(recs []sources.RawStation) {
	type key struct {
		code  string
		power float64
		known bool
	}
	index := map[key]int{}
	for _, r := range recs {
		for _, c := range r.Connectors {
			k := key{code: c.TypeCode}
			if c.PowerKW != nil {
				k.power, k.known = *c.PowerKW, true
			}
			if i, ok := index[k]; ok {
				m.Connectors[i].Quantity = max(m.Connectors[i].Quantity, c.Quantity)
				continue
			}
			index[k] = len(m.Connectors)
			m.Connectors = append(m.Connectors, MergedConnector{RawConnector: c, Source: r.Source})
		}
	}
}

func (m *Merged) quality(recs []sources.RawStation) float64 {
	q := 0.0
	if m.Name != "" {
		q += 0.1
	}
	if m.OperatorSlug != "" {
		q += 0.2
	}
	if m.Address != "" {
		q += 0.1
	}
	if slices.ContainsFunc(m.Connectors, func(c MergedConnector) bool { return c.PowerKW != nil }) {
		q += 0.3
	}
	if positionsAgree(recs) {
		q += 0.2
	}
	return q
}

// positionsAgree reports whether two different sources put the station
// within 50 m of each other.
func positionsAgree(recs []sources.RawStation) bool {
	for i, a := range recs {
		for _, b := range recs[i+1:] {
			if a.Source != b.Source && DistanceM(a.Lat, a.Lon, b.Lat, b.Lon) <= 50 {
				return true
			}
		}
	}
	return false
}

// DistanceM is the great-circle distance between two points in metres.
func DistanceM(lat1, lon1, lat2, lon2 float64) float64 {
	const r = 6371000
	rad := math.Pi / 180
	dlat, dlon := (lat2-lat1)*rad, (lon2-lon1)*rad
	h := math.Sin(dlat/2)*math.Sin(dlat/2) +
		math.Cos(lat1*rad)*math.Cos(lat2*rad)*math.Sin(dlon/2)*math.Sin(dlon/2)
	return 2 * r * math.Asin(math.Sqrt(h))
}

func newerFirst(a, b *time.Time) int {
	switch {
	case a == nil && b == nil:
		return 0
	case a == nil:
		return 1
	case b == nil:
		return -1
	}
	return b.Compare(*a)
}

// DisplayName is the station's name, or for listings without one (BEE
// rows, many OSM nodes) the operator and town: "Kazam, Bengaluru".
// operatorName is the known operator's own name, used over the source's
// spelling ("KAZAM") when the operator resolved.
func (m Merged) DisplayName(operatorName string) string {
	if m.Name != "" {
		return m.Name
	}
	base := operatorName
	if base == "" {
		base = m.OperatorText
	}
	if base == "" {
		base = "EV charging station"
	}
	if m.City != "" {
		return base + ", " + m.City
	}
	return base
}
