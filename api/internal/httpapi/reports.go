package httpapi

import (
	"encoding/json"
	"errors"
	"math"
	"mime"
	"net"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/prasanth-surya/voltmap/api/internal/reports"
	"github.com/prasanth-surya/voltmap/api/internal/status"
	"github.com/prasanth-surya/voltmap/api/internal/store"
)

// The browser's random id for itself, sent with every report.
const deviceHeader = "Device-Id"

var deviceRe = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)

type reportHandlers struct {
	stationHandlers
	reports    *reports.Service
	trustProxy bool
}

// create records a driver's report and returns the station as it now is.
func (h reportHandlers) create(w http.ResponseWriter, r *http.Request) {
	if mt, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); mt != "application/json" {
		writeError(w, r, http.StatusUnsupportedMediaType, "unsupported_media_type", "send the report as application/json", nil)
		return
	}
	fields := map[string]string{}
	device := h.device(r, fields)

	var body struct {
		Outcome string `json:"outcome"`
		Problem string `json:"problem"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&body); err != nil {
		fields["body"] = "must be a JSON object with outcome and, if it did not work, problem"
	} else {
		if body.Outcome != status.Working && body.Outcome != status.Broken {
			fields["outcome"] = "must be working or broken"
		}
		switch {
		case body.Problem == "":
		case !slices.Contains(reports.Problems, body.Problem):
			fields["problem"] = "must be one of " + strings.Join(reports.Problems, ", ")
		case body.Outcome != status.Broken:
			fields["problem"] = "goes only with outcome broken"
		}
	}
	if len(fields) > 0 {
		writeValidation(w, r, fields)
		return
	}

	id, ok := h.stationID(w, r)
	if !ok {
		return
	}
	err := h.reports.Submit(r.Context(), id, reports.Report{Outcome: body.Outcome, Problem: body.Problem},
		h.reports.Origin(device, clientIP(r, h.trustProxy)), time.Now())
	if h.failed(w, r, err) {
		return
	}
	h.station(w, r, id, http.StatusCreated)
}

// withdraw takes back the device's latest report, if it is recent.
func (h reportHandlers) withdraw(w http.ResponseWriter, r *http.Request) {
	fields := map[string]string{}
	device := h.device(r, fields)
	if len(fields) > 0 {
		writeValidation(w, r, fields)
		return
	}
	id, ok := h.stationID(w, r)
	if !ok {
		return
	}
	err := h.reports.Withdraw(r.Context(), id, h.reports.Origin(device, clientIP(r, h.trustProxy)), time.Now())
	if errors.Is(err, reports.ErrNothingToWithdraw) {
		writeError(w, r, http.StatusNotFound, "no_report", "no report from this device in the last hour", nil)
		return
	}
	if h.failed(w, r, err) {
		return
	}
	h.station(w, r, id, http.StatusOK)
}

func (h reportHandlers) device(r *http.Request, fields map[string]string) string {
	d := r.Header.Get(deviceHeader)
	if !deviceRe.MatchString(d) {
		fields[deviceHeader] = "must be 16 to 64 letters, digits, - or _"
	}
	return d
}

func (h reportHandlers) stationID(w http.ResponseWriter, r *http.Request) (string, bool) {
	id, err := h.store.StationID(r.Context(), chi.URLParam(r, "id"))
	if errors.Is(err, store.ErrNotFound) {
		writeNotFound(w, r)
		return "", false
	}
	if err != nil {
		h.internal(w, r, err)
		return "", false
	}
	return id, true
}

// failed writes the response for an error, rate limits included, and
// reports whether there was one.
func (h reportHandlers) failed(w http.ResponseWriter, r *http.Request, err error) bool {
	var limited *reports.RateLimited
	switch {
	case err == nil:
		return false
	case errors.As(err, &limited):
		w.Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(limited.RetryAfter.Seconds()))))
		writeError(w, r, http.StatusTooManyRequests, "rate_limited", "too many reports from this device or network", nil)
	default:
		h.internal(w, r, err)
	}
	return true
}

func (h reportHandlers) station(w http.ResponseWriter, r *http.Request, id string, code int) {
	st, err := h.store.Station(r.Context(), id)
	if err != nil {
		h.internal(w, r, err)
		return
	}
	writeJSON(w, code, st)
}

// clientIP is the address a request came from. Behind a trusted proxy it
// is the last X-Forwarded-For entry: the one the proxy added. Entries
// before it came from the client and may be made up.
func clientIP(r *http.Request, trustProxy bool) string {
	if trustProxy {
		xff := r.Header.Values("X-Forwarded-For")
		if len(xff) > 0 {
			parts := strings.Split(xff[len(xff)-1], ",")
			if ip := strings.TrimSpace(parts[len(parts)-1]); ip != "" {
				return ip
			}
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}
