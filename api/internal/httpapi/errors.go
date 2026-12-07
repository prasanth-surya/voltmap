package httpapi

import (
	"net/http"

	"github.com/go-chi/chi/v5/middleware"
)

type apiError struct {
	Code      string            `json:"code"`
	Message   string            `json:"message"`
	Fields    map[string]string `json:"fields,omitempty"`
	RequestID string            `json:"request_id"`
}

func writeError(w http.ResponseWriter, r *http.Request, status int, code, message string, fields map[string]string) {
	writeJSON(w, status, map[string]apiError{"error": {
		Code:      code,
		Message:   message,
		Fields:    fields,
		RequestID: middleware.GetReqID(r.Context()),
	}})
}

func writeValidation(w http.ResponseWriter, r *http.Request, fields map[string]string) {
	writeError(w, r, http.StatusBadRequest, "validation", "invalid request", fields)
}

func writeNotFound(w http.ResponseWriter, r *http.Request) {
	writeError(w, r, http.StatusNotFound, "not_found", "not found", nil)
}
