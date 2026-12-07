package canon

import (
	"encoding/json"
	"sync"

	"github.com/prasanth-surya/voltmap/api/data"
)

// India's land boundary (Natural Earth, India's view, public domain),
// widened by 3 km so coastal stations whose pins sit just offshore still
// count, and simplified to about 2,000 points. Built with PostGIS:
// ST_SimplifyPreserveTopology(ST_Buffer(india::geography, 3000)::geometry, 0.01).
type boundary struct {
	polygons [][][][2]float64 // polygon, ring, point as lon, lat; ring 0 is the outline
}

var (
	indiaOnce sync.Once
	india     boundary
)

func loadIndia() {
	raw, err := data.Files.ReadFile("india_boundary.json")
	if err != nil {
		panic("canon: india_boundary.json: " + err.Error())
	}
	var g struct {
		Coordinates [][][][2]float64 `json:"coordinates"`
	}
	if err := json.Unmarshal(raw, &g); err != nil {
		panic("canon: india_boundary.json: " + err.Error())
	}
	india.polygons = g.Coordinates
}

func (b boundary) contains(lat, lon float64) bool {
	for _, poly := range b.polygons {
		if len(poly) == 0 || !inRing(poly[0], lat, lon) {
			continue
		}
		inHole := false
		for _, hole := range poly[1:] {
			if inRing(hole, lat, lon) {
				inHole = true
				break
			}
		}
		if !inHole {
			return true
		}
	}
	return false
}

// inRing is the even-odd ray casting test.
func inRing(ring [][2]float64, lat, lon float64) bool {
	in := false
	for i, j := 0, len(ring)-1; i < len(ring); j, i = i, i+1 {
		xi, yi := ring[i][0], ring[i][1]
		xj, yj := ring[j][0], ring[j][1]
		if (yi > lat) != (yj > lat) && lon < (xj-xi)*(lat-yi)/(yj-yi)+xi {
			in = !in
		}
	}
	return in
}
