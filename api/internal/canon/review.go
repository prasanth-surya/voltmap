package canon

import (
	"context"
	"encoding/json"
	"strconv"

	"github.com/jackc/pgx/v5"
)

// openReview asks a moderator to check a match the scorer was unsure of.
// action says what the canonicaliser did: "merged" or "kept_apart". It
// reports false if the same question is already open.
func openReview(ctx context.Context, tx pgx.Tx, recordID int64, cand *candidate, score float64, action string) (bool, error) {
	payload, err := json.Marshal(map[string]any{
		"action":     action,
		"distance_m": int(cand.DistM),
		"name_sim":   cand.NameSim,
	})
	if err != nil {
		return false, err
	}
	tag, err := tx.Exec(ctx, `
		INSERT INTO review_queue (kind, subject_id, candidate_id, score, payload)
		VALUES ('match_uncertain', $1, $2, $3, $4)
		ON CONFLICT DO NOTHING`,
		strconv.FormatInt(recordID, 10), cand.stationID, score, payload)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() == 1, nil
}
