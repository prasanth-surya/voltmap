// Package config reads the API's settings from the environment.
// It is the only package that calls os.Getenv.
package config

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	Env         string // development, production or test
	HTTPAddr    string
	DatabaseURL string
	LogLevel    string

	OCMAPIKey string // Open Charge Map; only the importer needs it

	// The main overpass-api.de server asks automated jobs to go elsewhere,
	// so the default is another public instance.
	OverpassURL       string
	OverpassUserAgent string // Overpass servers refuse Go's default

	// Keys the hashes of drivers' device ids and addresses. Production
	// needs one; without it the API makes a new one at each start.
	ReportSecret []byte
	// Read the client address from X-Forwarded-For. Only behind a proxy
	// that sets it, as Caddy does in production.
	TrustProxy bool
}

// Load reads the environment and reports every problem at once, so a bad
// deploy fails with the full list instead of one variable at a time.
func Load() (Config, error) {
	c := Config{
		Env:         getenv("APP_ENV", "development"),
		HTTPAddr:    getenv("HTTP_ADDR", ":8080"),
		DatabaseURL: os.Getenv("DATABASE_URL"),
		LogLevel:    getenv("LOG_LEVEL", "info"),
		OCMAPIKey:   os.Getenv("OCM_API_KEY"),

		OverpassURL:       getenv("OVERPASS_URL", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"),
		OverpassUserAgent: getenv("OVERPASS_USER_AGENT", "charger-import/1.0"),
		ReportSecret:      []byte(os.Getenv("REPORT_SECRET")),
	}

	var problems []string
	if s := os.Getenv("TRUST_PROXY"); s != "" {
		b, err := strconv.ParseBool(s)
		if err != nil {
			problems = append(problems, fmt.Sprintf("TRUST_PROXY must be true or false, got %q", s))
		}
		c.TrustProxy = b
	}
	if n := len(c.ReportSecret); (n > 0 || c.Env == "production") && n < 32 {
		problems = append(problems, "REPORT_SECRET must be at least 32 characters")
	}
	if c.DatabaseURL == "" {
		problems = append(problems, "DATABASE_URL is required")
	}
	if !oneOf(c.Env, "development", "production", "test") {
		problems = append(problems, fmt.Sprintf("APP_ENV must be development, production or test, got %q", c.Env))
	}
	if !oneOf(c.LogLevel, "debug", "info", "warn", "error") {
		problems = append(problems, fmt.Sprintf("LOG_LEVEL must be debug, info, warn or error, got %q", c.LogLevel))
	}
	if len(problems) > 0 {
		return Config{}, errors.New("config: " + strings.Join(problems, "; "))
	}
	return c, nil
}

func getenv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func oneOf(v string, allowed ...string) bool {
	for _, a := range allowed {
		if v == a {
			return true
		}
	}
	return false
}
