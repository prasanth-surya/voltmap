// Command import fetches stations from one source into source_records.
//
//	import -source ocm          changes since the last good run
//	import -source ocm -full    everything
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

	"github.com/prasanth-surya/voltmap/api/internal/config"
	"github.com/prasanth-surya/voltmap/api/internal/importer"
	"github.com/prasanth-surya/voltmap/api/internal/sources"
	"github.com/prasanth-surya/voltmap/api/internal/sources/ocm"
	"github.com/prasanth-surya/voltmap/api/internal/store"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "import:", err)
		os.Exit(1)
	}
}

func run() error {
	name := flag.String("source", "", "source to import: ocm")
	full := flag.Bool("full", false, "fetch everything, not just changes since the last run")
	flag.Parse()

	cfg, err := config.Load()
	if err != nil {
		return err
	}
	src, err := newSource(*name, cfg)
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

	var since *time.Time
	if !*full {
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
	case "":
		return nil, errors.New("-source is required")
	}
	return nil, fmt.Errorf("unknown source %q", name)
}
