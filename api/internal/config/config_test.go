package config

import (
	"strings"
	"testing"
)

func TestLoadDefaults(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://localhost/voltmap")
	t.Setenv("APP_ENV", "")
	t.Setenv("HTTP_ADDR", "")
	t.Setenv("LOG_LEVEL", "")

	c, err := Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if c.Env != "development" || c.HTTPAddr != ":8080" || c.LogLevel != "info" {
		t.Errorf("unexpected defaults: %+v", c)
	}
}

func TestLoadReportsEveryProblem(t *testing.T) {
	t.Setenv("DATABASE_URL", "")
	t.Setenv("APP_ENV", "staging")
	t.Setenv("LOG_LEVEL", "loud")

	_, err := Load()
	if err == nil {
		t.Fatal("expected an error")
	}
	for _, want := range []string{"DATABASE_URL", "APP_ENV", "LOG_LEVEL"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error %q does not mention %s", err, want)
		}
	}
}

func TestLoadSourceKeys(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://localhost/voltmap")
	t.Setenv("OCM_API_KEY", "abc")

	c, err := Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if c.OCMAPIKey != "abc" {
		t.Errorf("OCMAPIKey = %q", c.OCMAPIKey)
	}
}

func TestLoadOverpassDefaults(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://localhost/voltmap")
	t.Setenv("OVERPASS_URL", "")
	t.Setenv("OVERPASS_USER_AGENT", "")

	c, err := Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if !strings.HasPrefix(c.OverpassURL, "https://") || c.OverpassUserAgent == "" {
		t.Errorf("overpass defaults: %q, %q", c.OverpassURL, c.OverpassUserAgent)
	}
}
