package canon

import "strings"

const maxSlugBase = 55

// StationSlug builds a URL slug like "pune-statiq-phoenix-mall-a1b2c3".
// suffix keeps slugs unique between stations with the same name.
func StationSlug(city, name, suffix string) string {
	c, n := slugWords(city), slugWords(name)
	words := n
	if len(c) > 0 && !hasPrefix(n, c) {
		words = append(c, n...)
	}
	base := ""
	for _, w := range words {
		next := w
		if base != "" {
			next = base + "-" + w
		}
		if len(next) > maxSlugBase {
			break
		}
		base = next
	}
	if base == "" {
		base = "station"
	}
	return base + "-" + suffix
}

// slugWords keeps ASCII letters and digits; everything else splits words.
func slugWords(s string) []string {
	return strings.FieldsFunc(strings.ToLower(s), func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9')
	})
}

func hasPrefix(words, prefix []string) bool {
	if len(prefix) > len(words) {
		return false
	}
	for i, p := range prefix {
		if words[i] != p {
			return false
		}
	}
	return true
}
