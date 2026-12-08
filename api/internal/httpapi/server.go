// Package httpapi is the HTTP layer: router, middleware and handlers.
package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/rs/zerolog"

	"github.com/prasanth-surya/voltmap/api/internal/reports"
	"github.com/prasanth-surya/voltmap/api/internal/store"
	"github.com/prasanth-surya/voltmap/api/internal/vehicles"
)

// Pinger is the part of the database pool the health checks need.
type Pinger interface {
	Ping(ctx context.Context) error
}

// Deps is what the API is built from.
type Deps struct {
	Log      zerolog.Logger
	DB       Pinger
	Store    *store.Store
	Reports  *reports.Service
	Vehicles vehicles.List
	// Read client addresses from X-Forwarded-For; see clientIP.
	TrustProxy bool
}

func NewRouter(d Deps) http.Handler {
	log, db := d.Log, d.DB
	r := chi.NewRouter()
	r.Use(requestID)
	r.Use(requestLogger(log))
	r.Use(middleware.Recoverer)

	r.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	r.Get("/readyz", func(w http.ResponseWriter, req *http.Request) {
		ctx, cancel := context.WithTimeout(req.Context(), 2*time.Second)
		defer cancel()
		if err := db.Ping(ctx); err != nil {
			log.Warn().Err(err).Msg("readyz: database ping failed")
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "not_ready"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "ready"})
	})

	h := stationHandlers{log: log, store: d.Store}
	rh := reportHandlers{stationHandlers: h, reports: d.Reports, trustProxy: d.TrustProxy}
	r.Route("/v1", func(r chi.Router) {
		r.Get("/stations", h.list)
		r.Get("/stations/near", h.near)
		r.Get("/stations/points", h.points)
		r.Get("/stations/{id}", h.get)
		r.Post("/stations/{id}/reports", rh.create)
		r.Delete("/stations/{id}/reports/latest", rh.withdraw)
		r.Get("/connector-types", h.connectorTypes)
		r.Get("/operators", h.operators)
		r.Get("/sources", h.sources)
		// The car list changes only with a release, so browsers may keep it
		// for an hour.
		r.Get("/vehicles", func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Cache-Control", "public, max-age=3600")
			writeJSON(w, http.StatusOK, d.Vehicles)
		})
	})
	return r
}

// requestID gives every request a random id, echoed in X-Request-Id and
// stored where middleware.GetReqID finds it. chi's own RequestID embeds the
// hostname, which should not leave the server.
func requestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var b [8]byte
		_, _ = rand.Read(b[:])
		id := hex.EncodeToString(b[:])
		w.Header().Set("X-Request-Id", id)
		ctx := context.WithValue(r.Context(), middleware.RequestIDKey, id)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func requestLogger(log zerolog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
			next.ServeHTTP(ww, r)
			log.Info().
				Str("method", r.Method).
				Str("path", r.URL.Path).
				Int("status", ww.Status()).
				Int("bytes", ww.BytesWritten()).
				Dur("took", time.Since(start)).
				Str("request_id", middleware.GetReqID(r.Context())).
				Msg("request")
		})
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
