package sources

import (
	"context"
	"net/http"
	"time"
)

const maxBackoff = 15 * time.Minute

// Retry calls attempt until it succeeds, fails for good, or retries run
// out. attempt returns the HTTP status it got; 429 and 5xx are retried
// after backoff, doubled each time. Any other non-200 status ends with an
// *HTTPError for url.
func Retry(ctx context.Context, url string, backoff time.Duration, retries int, attempt func() (int, error)) error {
	wait := backoff
	for try := 0; ; try++ {
		status, err := attempt()
		if err != nil || status == http.StatusOK {
			return err
		}
		herr := &HTTPError{Status: status, URL: url}
		if !retryable(status) || try >= retries {
			return herr
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(wait):
		}
		wait = min(wait*2, maxBackoff)
	}
}

func retryable(status int) bool {
	return status == http.StatusTooManyRequests || status >= 500
}
