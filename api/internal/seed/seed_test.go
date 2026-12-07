package seed_test

import (
	"context"
	"testing"

	"github.com/prasanth-surya/voltmap/api/internal/canon"
	"github.com/prasanth-surya/voltmap/api/internal/seed"
	"github.com/prasanth-surya/voltmap/api/internal/testdb"
)

func TestSeedIsRepeatable(t *testing.T) {
	pool := testdb.Open(t)
	ctx := context.Background()
	for range 2 {
		if _, err := seed.ConnectorTypes(ctx, pool); err != nil {
			t.Fatal(err)
		}
		if _, err := seed.Operators(ctx, pool); err != nil {
			t.Fatal(err)
		}
	}

	ops, err := canon.LoadOperators()
	if err != nil {
		t.Fatal(err)
	}
	var operators int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM operators`).Scan(&operators); err != nil {
		t.Fatal(err)
	}
	if operators != len(ops) {
		t.Errorf("%d operators in the database, %d in the file", operators, len(ops))
	}

	var slug string
	if err := pool.QueryRow(ctx, `
		SELECT o.slug FROM operator_aliases a JOIN operators o ON o.id = a.operator_id
		WHERE a.alias = 'jio bp'`).Scan(&slug); err != nil {
		t.Fatal(err)
	}
	if slug != "jio_bp_pulse" {
		t.Errorf("alias 'jio bp' points at %q", slug)
	}
}
