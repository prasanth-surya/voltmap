package canon

import "testing"

func TestStationSlug(t *testing.T) {
	cases := []struct{ city, name, want string }{
		{"Pune", "Statiq Phoenix Mall", "pune-statiq-phoenix-mall-a1b2c3"},
		{"Nashik", "Nashik EV Point", "nashik-ev-point-a1b2c3"},
		{"", "Celectric", "celectric-a1b2c3"},
		{"New Delhi", "", "new-delhi-a1b2c3"},
		{"पुणे", "चार्जिंग", "station-a1b2c3"},
		{"Bengaluru", "Jio-bp pulse @ Brigade Road (Basement 2), Ashok Nagar, Shanthala Nagar", "bengaluru-jio-bp-pulse-brigade-road-basement-2-ashok-a1b2c3"},
	}
	for _, c := range cases {
		if got := StationSlug(c.city, c.name, "a1b2c3"); got != c.want {
			t.Errorf("StationSlug(%q, %q) = %q, want %q", c.city, c.name, got, c.want)
		}
	}
}
