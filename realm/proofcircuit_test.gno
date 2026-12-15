package proofcircuit

import "testing"

func TestPanelReservesFullRevealWindow(t *testing.T) {
	bounty := &task{deadline: 1800000000, panel: &reviewPanel{}}
	last := bounty.deadline + grace - (24*60*60 + 300 + 12*60*60)
	if !fitsChallengeWindow(bounty, last-1) || fitsChallengeWindow(bounty, last) {
		t.Fatal("a panel proposal must reserve a full day to challenge, five minutes to commit and twelve hours to reveal")
	}
	bounty.panel = nil
	last = bounty.deadline + grace - 24*60*60
	if !fitsChallengeWindow(bounty, last-1) || fitsChallengeWindow(bounty, last) {
		t.Fatal("a non-panel challenge must keep its original window")
	}
}

func TestProtocolFee(t *testing.T) {
	cases := []struct{ amount, fee int64 }{
		{0, 0}, {1, 0}, {49, 0}, {50, 1}, {999, 19}, {1000000, 20000}, {absoluteCap, 20000000},
	}
	for _, c := range cases {
		if got := protocolFee(c.amount); got != c.fee || got > c.amount {
			t.Errorf("fee(%d) = %d, expected %d", c.amount, got, c.fee)
		}
	}
}

func TestVerificationConflicts(t *testing.T) {
	worker := address("g1dpw937a3552us73u9e4mw6ltuw87ejat8hzmx0")
	independent := address("g1r95r4puygzu4ktlxml797y85mmf367ysflkwxm")
	tsk := &task{poster: admin, worker: worker}
	oldVerifier := verifier
	defer func() { verifier = oldVerifier; delete(reviewers, independent) }()
	verifier = admin
	if independentHolder(admin, tsk) {
		t.Fatal("poster-verifier must be disqualified")
	}
	verifier = worker
	if independentHolder(worker, tsk) {
		t.Fatal("worker-verifier must be disqualified")
	}
	verifier = independent
	if !independentHolder(independent, tsk) {
		t.Fatal("independent authorized verifier can place a hold")
	}
	if independentReviewer(independent, tsk) {
		t.Fatal("verifier role alone gives no reviewer authority")
	}
	reviewers[independent] = true
	if independentReviewer(independent, tsk) {
		t.Fatal("dual-role verifier cannot independently review")
	}
	verifier = admin
	if !independentReviewer(independent, tsk) {
		t.Fatal("authorized independent reviewer can rule")
	}
	tsk.worker = independent
	if independentReviewer(independent, tsk) || independentHolder(independent, tsk) {
		t.Fatal("a task party cannot use either role")
	}
}

func TestCommitmentValidation(t *testing.T) {
	digest := "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
	if !validHex(digest, 64) || !validHex(digest[:32], 32) {
		t.Fatal("valid commitment failed")
	}
	for _, invalid := range []string{"", "A" + digest[1:], "z" + digest[1:], "00000000000000000000000000000000"} {
		if validHex(invalid, 64) || validHex(invalid, 32) {
			t.Fatal("noncanonical commitment accepted")
		}
	}
}
