package httpapi

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/rs/zerolog"
)

type fakeDB struct{ err error }

func (f fakeDB) Ping(context.Context) error { return f.err }

func TestHealthChecks(t *testing.T) {
	tests := []struct {
		name   string
		path   string
		dbErr  error
		status int
	}{
		{"healthz ignores the database", "/healthz", errors.New("down"), http.StatusOK},
		{"readyz with database up", "/readyz", nil, http.StatusOK},
		{"readyz with database down", "/readyz", errors.New("down"), http.StatusServiceUnavailable},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			h := NewRouter(zerolog.New(io.Discard), fakeDB{err: tt.dbErr}, nil, nil, false)
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, tt.path, nil))

			if rec.Code != tt.status {
				t.Errorf("status = %d, want %d", rec.Code, tt.status)
			}
			if id := rec.Header().Get("X-Request-Id"); len(id) != 16 {
				t.Errorf("X-Request-Id = %q, want 16 hex chars", id)
			}
		})
	}
}
