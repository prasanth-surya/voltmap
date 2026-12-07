// Package sources defines what every station data source produces.
package sources

import (
	"context"
	"encoding/json"
	"fmt"
	"time"
)

// Access values for RawStation.Access.
const (
	AccessPublic     = "public"
	AccessRestricted = "restricted"
	AccessPrivate    = "private"
	AccessUnknown    = "unknown"
)

type RawConnector struct {
	SourceType string   `json:"source_type"` // the source's own label, kept for mapping reports
	TypeCode   string   `json:"type_code"`   // taxonomy code, "unknown" if unmapped
	PowerKW    *float64 `json:"power_kw,omitempty"`
	Quantity   int      `json:"quantity"`
	Current    string   `json:"current"` // ac, dc or unknown
}

type RawStation struct {
	Source        string         `json:"source"`
	ExternalID    string         `json:"external_id"`
	Name          string         `json:"name"`
	OperatorText  string         `json:"operator_text,omitempty"`
	Address       string         `json:"address,omitempty"`
	City          string         `json:"city,omitempty"`
	State         string         `json:"state,omitempty"`
	Pincode       string         `json:"pincode,omitempty"`
	Lat           float64        `json:"lat"`
	Lon           float64        `json:"lon"`
	Access        string         `json:"access"`
	Active        bool           `json:"active"`
	FeeText       string         `json:"fee_text,omitempty"`
	Connectors    []RawConnector `json:"connectors"`
	SourceUpdated *time.Time     `json:"source_updated,omitempty"`
	Evidence      []Evidence     `json:"evidence,omitempty"`

	Raw json.RawMessage `json:"-"` // the record exactly as the source sent it
}

// Evidence is something a source says about whether the station works,
// with the date it was true. Kinds match the status engine's: listing,
// verified, checkin.
type Evidence struct {
	Kind       string    `json:"kind"`
	Status     string    `json:"status"` // working or broken
	ObservedAt time.Time `json:"observed_at"`
	Note       string    `json:"note,omitempty"`
}

// Source fetches every station a source has changed since the given time,
// or all of them when since is nil.
type Source interface {
	Name() string
	Fetch(ctx context.Context, since *time.Time) ([]RawStation, error)
}

// HTTPError is returned when a source answers with a non-2xx status.
type HTTPError struct {
	Status int
	URL    string
}

func (e *HTTPError) Error() string {
	return fmt.Sprintf("%s: HTTP %d", e.URL, e.Status)
}
