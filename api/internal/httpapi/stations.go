package httpapi

import (
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/rs/zerolog"

	"github.com/prasanth-surya/voltmap/api/internal/sources"
	"github.com/prasanth-surya/voltmap/api/internal/status"
	"github.com/prasanth-surya/voltmap/api/internal/store"
)

type stationHandlers struct {
	log   zerolog.Logger
	store *store.Store
}

func (h stationHandlers) internal(w http.ResponseWriter, r *http.Request, err error) {
	h.log.Error().Err(err).Str("path", r.URL.Path).Msg("request failed")
	writeError(w, r, http.StatusInternalServerError, "internal", "something went wrong", nil)
}

// stationFilter reads the filters the list and the map points share.
func stationFilter(q *query) store.StationFilter {
	return store.StationFilter{
		BBox:            q.bbox("bbox"),
		Types:           q.types("types"),
		MinKW:           q.float("min_kw", 0, 0, 1000, false),
		Operator:        q.match("operator", slugRe, "must be an operator slug"),
		Access:          q.oneOf("access", sources.AccessPublic, sources.AccessRestricted, sources.AccessPrivate, sources.AccessUnknown),
		IncludeInactive: q.bool("include_inactive"),
		Status:          q.oneOf("status", status.LikelyWorking, status.LikelyBroken, status.Unknown),
	}
}

func (h stationHandlers) list(w http.ResponseWriter, r *http.Request) {
	q := newQuery(r.URL.Query())
	f := stationFilter(q)
	f.Cursor = q.match("cursor", uuidRe, "must be a next_cursor from an earlier page")
	f.Limit = q.int("limit", 1000, 1, 5000)
	if !q.ok() {
		writeValidation(w, r, q.fields)
		return
	}
	stations, next, err := h.store.Stations(r.Context(), f)
	if err != nil {
		h.internal(w, r, err)
		return
	}
	var cursor *string
	if next != "" {
		cursor = &next
	}
	writeJSON(w, http.StatusOK, map[string]any{"stations": nonNilSlice(stations), "next_cursor": cursor})
}

// points returns every matching station as a compact map pin.
func (h stationHandlers) points(w http.ResponseWriter, r *http.Request) {
	q := newQuery(r.URL.Query())
	f := stationFilter(q)
	if !q.ok() {
		writeValidation(w, r, q.fields)
		return
	}
	pts, err := h.store.StationPoints(r.Context(), f)
	if err != nil {
		h.internal(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"points": nonNilSlice(pts)})
}

func (h stationHandlers) sources(w http.ResponseWriter, r *http.Request) {
	srcs, err := h.store.Sources(r.Context())
	if err != nil {
		h.internal(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sources": nonNilSlice(srcs)})
}

func (h stationHandlers) near(w http.ResponseWriter, r *http.Request) {
	q := newQuery(r.URL.Query())
	f := store.NearFilter{
		Lat:      q.float("lat", 0, -90, 90, true),
		Lon:      q.float("lon", 0, -180, 180, true),
		RadiusM:  q.float("radius_km", 10, 0.1, 100, false) * 1000,
		Types:    q.types("types"),
		MinKW:    q.float("min_kw", 0, 0, 1000, false),
		Operator: q.match("operator", slugRe, "must be an operator slug"),
		Status:   q.oneOf("status", status.LikelyWorking, status.LikelyBroken, status.Unknown),
		Limit:    q.int("limit", 20, 1, 100),
	}
	if !q.ok() {
		writeValidation(w, r, q.fields)
		return
	}
	stations, err := h.store.StationsNear(r.Context(), f)
	if err != nil {
		h.internal(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"stations": nonNilSlice(stations)})
}

func (h stationHandlers) get(w http.ResponseWriter, r *http.Request) {
	st, err := h.store.Station(r.Context(), chi.URLParam(r, "id"))
	if errors.Is(err, store.ErrNotFound) {
		writeNotFound(w, r)
		return
	}
	if err != nil {
		h.internal(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (h stationHandlers) connectorTypes(w http.ResponseWriter, r *http.Request) {
	types, err := h.store.ConnectorTypes(r.Context())
	if err != nil {
		h.internal(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"connector_types": types})
}

func (h stationHandlers) operators(w http.ResponseWriter, r *http.Request) {
	ops, err := h.store.Operators(r.Context())
	if err != nil {
		h.internal(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"operators": ops})
}

// nonNilSlice makes an empty result encode as [] rather than null.
func nonNilSlice[T any](s []T) []T {
	if s == nil {
		return []T{}
	}
	return s
}
