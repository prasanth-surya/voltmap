// Command import fetches stations from a source into source_records, then
// turns new and changed records into stations.
//
//	import -source ocm          changes since the last good run
//	import -source ocm -full    everything
//	import -rebuild             rebuild every station, after changing merge rules
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/prasanth-surya/voltmap/api/internal/canon"
	"github.com/prasanth-surya/voltmap/api/internal/config"
	"github.com/prasanth-surya/voltmap/api/internal/importer"
	"github.com/prasanth-surya/voltmap/api/internal/sources"
	"github.com/prasanth-surya/voltmap/api/internal/sources/ocm"
	"github.com/prasanth-surya/voltmap/api/internal/sources/osm"
	"github.com/prasanth-surya/voltmap/api/internal/store"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "import:", err)
		os.Exit(1)
	}
}

func run() error {
	name := flag.String("source", "", "source to import: ocm or osm")
	full := flag.Bool("full", false, "fetch everything, not just changes since the last run")
	rebuild := flag.Bool("rebuild", false, "rebuild every station from its source records")
	flag.Parse()
	if *name == "" && !*rebuild {
		return errors.New("give -source, -rebuild or both")
	}

	cfg, err := config.Load()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	pool, err := store.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	if *name != "" {
		src, err := newSource(*name, cfg)
		if err != nil {
			return err
		}
		if err := importSource(ctx, pool, src, *full); err != nil {
			return err
		}
	}
	if *rebuild {
		if _, err := pool.Exec(ctx,
			`UPDATE source_records SET processed_at = NULL WHERE station_id IS NOT NULL`); err != nil {
			return err
		}
	}

	start := time.Now()
	c, err := canon.Canonicalise(ctx, pool)
	if err != nil {
		return err
	}
	fmt.Printf("stations: %d records, %d created, %d matched, %d updated, %d for review in %s\n",
		c.Processed, c.Created, c.Matched, c.Updated, c.Review, time.Since(start).Round(time.Millisecond))
	return nil
}

func importSource(ctx context.Context, pool *pgxpool.Pool, src sources.Source, full bool) error {
	var since *time.Time
	if !full {
		var err error
		if since, err = importer.Since(ctx, pool, src.Name()); err != nil {
			return err
		}
	}
	start := time.Now()
	res, err := importer.Run(ctx, pool, src, since)
	if err != nil {
		return err
	}
	scope := "full"
	if since != nil {
		scope = "since " + since.Format(time.RFC3339)
	}
	fmt.Printf("%s (%s): %d seen, %d new, %d changed, %d skipped in %s\n",
		src.Name(), scope, res.Seen, res.New, res.Changed, res.Skipped,
		time.Since(start).Round(time.Millisecond))
	return nil
}

func newSource(name string, cfg config.Config) (sources.Source, error) {
	switch name {
	case "ocm":
		if cfg.OCMAPIKey == "" {
			return nil, errors.New("OCM_API_KEY is required for -source ocm")
		}
		return ocm.New(cfg.OCMAPIKey), nil
	case "osm":
		return osm.New(cfg.OverpassURL, cfg.OverpassUserAgent), nil
	}
	return nil, fmt.Errorf("unknown source %q", name)
}
