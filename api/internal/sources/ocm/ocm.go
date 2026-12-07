// Package ocm reads stations from Open Charge Map (https://openchargemap.org).
// Data is ODbL licensed and must be attributed wherever it is shown.
package ocm

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/prasanth-surya/voltmap/api/internal/canon"
	"github.com/prasanth-surya/voltmap/api/internal/sources"
)

const (
	DefaultBaseURL = "https://api.openchargemap.io/v3"
	// India has about 2,000 stations on OCM; a full response this size
	// means the country outgrew one request and we would miss stations.
	maxResults = 20000
	maxBackoff = 15 * time.Minute
)

type Client struct {
	BaseURL string
	APIKey  string
	HTTP    *http.Client
	Backoff time.Duration // first wait after a 429 or 5xx, doubled on each retry
	Retries int
}

func New(apiKey string) *Client {
	return &Client{
		BaseURL: DefaultBaseURL,
		APIKey:  apiKey,
		HTTP:    &http.Client{Timeout: 2 * time.Minute},
		Backoff: time.Minute,
		Retries: 3,
	}
}

func (c *Client) Name() string { return "ocm" }

// Fetch returns every Indian station changed since the given time, or all
// of them when since is nil. It makes two requests: reference data to
// turn ids into names, then the stations.
func (c *Client) Fetch(ctx context.Context, since *time.Time) ([]sources.RawStation, error) {
	var ref referenceData
	if err := c.get(ctx, "/referencedata/", nil, &ref); err != nil {
		return nil, err
	}

	q := url.Values{
		"countrycode": {"IN"},
		"maxresults":  {strconv.Itoa(maxResults)},
		"compact":     {"true"},
		"verbose":     {"false"},
	}
	if since != nil {
		q.Set("modifiedsince", since.UTC().Format(time.RFC3339))
	}
	var raws []json.RawMessage
	if err := c.get(ctx, "/poi/", q, &raws); err != nil {
		return nil, err
	}
	if len(raws) >= maxResults {
		return nil, fmt.Errorf("ocm: got %d stations, the request limit; split the query", len(raws))
	}

	m := ref.mapper()
	out := make([]sources.RawStation, 0, len(raws))
	for _, raw := range raws {
		var p poi
		if err := json.Unmarshal(raw, &p); err != nil {
			return nil, fmt.Errorf("ocm: decode station: %w", err)
		}
		s := m.station(p)
		s.Raw = raw
		out = append(out, s)
	}
	return out, nil
}

func (c *Client) get(ctx context.Context, path string, q url.Values, v any) error {
	wait := c.Backoff
	for attempt := 0; ; attempt++ {
		status, err := c.getOnce(ctx, path, q, v)
		if err != nil || status == http.StatusOK {
			return err
		}
		herr := &sources.HTTPError{Status: status, URL: c.BaseURL + path}
		if !retryable(status) || attempt >= c.Retries {
			return herr
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(wait):
		}
		wait = min(wait*2, maxBackoff)
	}
}

func (c *Client) getOnce(ctx context.Context, path string, q url.Values, v any) (int, error) {
	u := c.BaseURL + path
	if len(q) > 0 {
		u += "?" + q.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return 0, err
	}
	req.Header.Set("X-API-Key", c.APIKey)
	req.Header.Set("Accept", "application/json")
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return resp.StatusCode, nil
	}
	if err := json.NewDecoder(resp.Body).Decode(v); err != nil {
		return 0, fmt.Errorf("ocm: decode %s: %w", path, err)
	}
	return http.StatusOK, nil
}

func retryable(status int) bool {
	return status == http.StatusTooManyRequests || status >= 500
}

type referenceData struct {
	Operators       []idTitle
	ConnectionTypes []idTitle
}

type idTitle struct {
	ID    int
	Title string
}

type poi struct {
	ID                   int
	OperatorID           *int
	UsageTypeID          *int
	StatusTypeID         *int
	UsageCost            string
	DateCreated          *time.Time
	DateLastStatusUpdate *time.Time
	DateLastVerified     *time.Time
	AddressInfo          struct {
		Title           string
		AddressLine1    string
		AddressLine2    string
		Town            string
		StateOrProvince string
		Postcode        string
		Latitude        float64
		Longitude       float64
	}
	Connections []struct {
		ConnectionTypeID int
		CurrentTypeID    *int
		PowerKW          *float64
		Quantity         *int
	}
}

type mapper struct {
	operators       map[int]string
	connectionTypes map[int]string
}

func (r referenceData) mapper() mapper {
	m := mapper{operators: map[int]string{}, connectionTypes: map[int]string{}}
	for _, o := range r.Operators {
		m.operators[o.ID] = operatorName(o.Title)
	}
	for _, t := range r.ConnectionTypes {
		m.connectionTypes[t.ID] = strings.TrimSpace(t.Title)
	}
	return m
}

// OCM titles carry notes in brackets: "Statiq (IN)", "GE WattStation (No
// longer active)". Placeholders like "(Unknown Operator)" are all bracket
// and come out empty.
var trailingNote = regexp.MustCompile(`\s*\([^()]*\)\s*$`)

func operatorName(title string) string {
	for {
		t := trailingNote.ReplaceAllString(title, "")
		if t == title {
			return strings.TrimSpace(t)
		}
		title = t
	}
}

func (m mapper) station(p poi) sources.RawStation {
	a := p.AddressInfo
	s := sources.RawStation{
		Source:        "ocm",
		ExternalID:    strconv.Itoa(p.ID),
		Name:          strings.TrimSpace(a.Title),
		Address:       joinNonEmpty(", ", a.AddressLine1, a.AddressLine2),
		City:          strings.TrimSpace(a.Town),
		State:         strings.TrimSpace(a.StateOrProvince),
		Pincode:       strings.TrimSpace(a.Postcode),
		Lat:           a.Latitude,
		Lon:           a.Longitude,
		Access:        access(p.UsageTypeID),
		Active:        active(p.StatusTypeID),
		FeeText:       strings.TrimSpace(p.UsageCost),
		SourceUpdated: latest(p.DateCreated, p.DateLastStatusUpdate, p.DateLastVerified),
	}
	if p.OperatorID != nil {
		s.OperatorText = m.operators[*p.OperatorID]
	}
	for _, c := range p.Connections {
		code := canon.FromOCM(c.ConnectionTypeID, c.PowerKW)
		qty := 1
		if c.Quantity != nil && *c.Quantity > 0 {
			qty = *c.Quantity
		}
		s.Connectors = append(s.Connectors, sources.RawConnector{
			SourceType: m.connectionTypes[c.ConnectionTypeID],
			TypeCode:   code,
			PowerKW:    canon.CleanPower(code, c.PowerKW),
			Quantity:   qty,
			Current:    current(c.CurrentTypeID),
		})
	}
	return s
}

// UsageType ids from /v3/referencedata/.
func access(id *int) string {
	if id == nil {
		return sources.AccessUnknown
	}
	switch *id {
	case 1, 4, 5, 7: // public, membership, pay at location, notice required
		return sources.AccessPublic
	case 6: // staff, visitors or customers
		return sources.AccessRestricted
	case 2, 3: // restricted access, privately owned
		return sources.AccessPrivate
	}
	return sources.AccessUnknown
}

// StatusType ids 100 not operational, 150 planned, 200 and 210 removed.
func active(id *int) bool {
	if id == nil {
		return true
	}
	switch *id {
	case 100, 150, 200, 210:
		return false
	}
	return true
}

// CurrentType ids 10 and 20 are AC single and three phase, 30 is DC.
func current(id *int) string {
	if id == nil {
		return "unknown"
	}
	switch *id {
	case 10, 20:
		return "ac"
	case 30:
		return "dc"
	}
	return "unknown"
}

func latest(ts ...*time.Time) *time.Time {
	var out *time.Time
	for _, t := range ts {
		if t != nil && (out == nil || t.After(*out)) {
			out = t
		}
	}
	return out
}

func joinNonEmpty(sep string, parts ...string) string {
	var kept []string
	for _, p := range parts {
		if p = strings.TrimSpace(p); p != "" {
			kept = append(kept, p)
		}
	}
	return strings.Join(kept, sep)
}
