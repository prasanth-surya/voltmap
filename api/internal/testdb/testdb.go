// Package testdb opens the database for integration tests. Tests that use
// it are skipped unless TEST_DATABASE_URL is set.
package testdb

import (
	"context"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"

	"github.com/prasanth-surya/voltmap/api/internal/seed"
	"github.com/prasanth-surya/voltmap/api/internal/store"
	"github.com/prasanth-surya/voltmap/api/migrations"
)

// Open connects to TEST_DATABASE_URL, brings its schema up to date and
// loads the reference data.
func Open(t *testing.T) *pgxpool.Pool {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := store.Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	db := stdlib.OpenDBFromPool(pool)
	defer db.Close()
	p, err := migrations.NewProvider(db)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := p.Up(ctx); err != nil {
		t.Fatal(err)
	}
	if err := seed.All(ctx, pool); err != nil {
		t.Fatal(err)
	}
	return pool
}
