// Package data embeds the curated reference files that are seeded into the
// database: connector taxonomy now, vehicles and operator aliases later.
package data

import "embed"

//go:embed *.json
var Files embed.FS
