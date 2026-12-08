package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"

	"github.com/prasanth-surya/voltmap/api/internal/vehicles"
)

// vehiclesHandler serves the car list, encoded once. Browsers keep it but
// ask each time whether it changed (no-cache with an ETag): an unchanged
// list costs a 304, and a new release's list shows at once.
func vehiclesHandler(list vehicles.List) http.HandlerFunc {
	body, err := json.Marshal(list)
	if err != nil {
		panic(err) // the list is checked when loaded; this cannot fail
	}
	sum := sha256.Sum256(body)
	etag := `"` + hex.EncodeToString(sum[:8]) + `"`
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "public, no-cache")
		w.Header().Set("ETag", etag)
		if r.Header.Get("If-None-Match") == etag {
			w.WriteHeader(http.StatusNotModified)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(body)
	}
}
