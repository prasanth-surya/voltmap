package httpapi

import (
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/prasanth-surya/voltmap/api/internal/canon"
	"github.com/prasanth-surya/voltmap/api/internal/store"
)

// query reads URL parameters and collects every problem, so a client sees
// all of them in one response.
type query struct {
	v      url.Values
	fields map[string]string
}

func newQuery(v url.Values) *query { return &query{v: v, fields: map[string]string{}} }

func (q *query) fail(name, msg string) { q.fields[name] = msg }

func (q *query) ok() bool { return len(q.fields) == 0 }

func (q *query) float(name string, def, min, max float64, required bool) float64 {
	s := q.v.Get(name)
	if s == "" {
		if required {
			q.fail(name, "is required")
		}
		return def
	}
	f, err := strconv.ParseFloat(s, 64)
	if err != nil || f < min || f > max {
		q.fail(name, fmt.Sprintf("must be a number from %g to %g", min, max))
		return def
	}
	return f
}

func (q *query) int(name string, def, min, max int) int {
	s := q.v.Get(name)
	if s == "" {
		return def
	}
	n, err := strconv.Atoi(s)
	if err != nil || n < min || n > max {
		q.fail(name, fmt.Sprintf("must be a whole number from %d to %d", min, max))
		return def
	}
	return n
}

func (q *query) bool(name string) bool {
	s := q.v.Get(name)
	if s == "" {
		return false
	}
	b, err := strconv.ParseBool(s)
	if err != nil {
		q.fail(name, "must be true or false")
	}
	return b
}

func (q *query) oneOf(name string, allowed ...string) string {
	s := q.v.Get(name)
	if s != "" && !slices.Contains(allowed, s) {
		q.fail(name, "must be one of "+strings.Join(allowed, ", "))
		return ""
	}
	return s
}

var (
	slugRe = regexp.MustCompile(`^[a-z0-9_]+$`)
	uuidRe = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
)

func (q *query) match(name string, re *regexp.Regexp, msg string) string {
	s := q.v.Get(name)
	if s != "" && !re.MatchString(s) {
		q.fail(name, msg)
		return ""
	}
	return s
}

// types reads a comma-separated list of connector type codes.
func (q *query) types(name string) []string {
	s := q.v.Get(name)
	if s == "" {
		return nil
	}
	codes := strings.Split(s, ",")
	for _, c := range codes {
		if !slices.Contains(canon.Codes, c) {
			q.fail(name, "unknown connector type "+strconv.Quote(c))
			return nil
		}
	}
	return codes
}

// bbox reads "minLon,minLat,maxLon,maxLat".
func (q *query) bbox(name string) store.BBox {
	const msg = "must be minLon,minLat,maxLon,maxLat with min below max"
	parts := strings.Split(q.v.Get(name), ",")
	if q.v.Get(name) == "" {
		q.fail(name, "is required")
		return store.BBox{}
	}
	if len(parts) != 4 {
		q.fail(name, msg)
		return store.BBox{}
	}
	var n [4]float64
	for i, p := range parts {
		f, err := strconv.ParseFloat(strings.TrimSpace(p), 64)
		if err != nil {
			q.fail(name, msg)
			return store.BBox{}
		}
		n[i] = f
	}
	b := store.BBox{MinLon: n[0], MinLat: n[1], MaxLon: n[2], MaxLat: n[3]}
	if b.MinLon >= b.MaxLon || b.MinLat >= b.MaxLat ||
		b.MinLon < -180 || b.MaxLon > 180 || b.MinLat < -90 || b.MaxLat > 90 {
		q.fail(name, msg)
	}
	return b
}
