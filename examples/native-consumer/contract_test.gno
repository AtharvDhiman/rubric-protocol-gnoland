package circuitconsumer

import (
	"chain"
	"strings"
	"testing"
	"time"

	"gno.land/r/demo/proofcircuit"
)

func TestConsumerAcceptsOnlyBoundPaidWork(cur realm, t *testing.T) {
	poster := address("g1r95r4puygzu4ktlxml797y85mmf367ysflkwxm")
	worker := address("g1dpw937a3552us73u9e4mw6ltuw87ejat8hzmx0")
	id, rubric := strings.Repeat("a", 32), strings.Repeat("b", 64)
	submission, decision := strings.Repeat("c", 64), strings.Repeat("d", 64)
	coins := chain.Coins{{Denom: "ugnot", Amount: 1000000}}
	testing.IssueCoins(chain.PackageAddress("gno.land/r/demo/proofcircuit"), coins)
	testing.SetOriginCaller(poster)
	testing.SetOriginSend(coins)
	proofcircuit.Seal(cross(cur), id, rubric, time.Now().Unix()+60, 1000000)
	testing.SetOriginSend(nil)
	testing.SetOriginCaller(worker)
	proofcircuit.SubmitWork(cross(cur), id, submission)
	if VerifyDeveloperBounty(id, rubric, decision) {
		t.Fatal("a submission is not a paid settlement")
	}
	testing.SetOriginCaller(bootstrap)
	proofcircuit.RecordVerdict(cross(cur), id, submission, decision, true, 70)
	if !VerifyDeveloperBounty(id, rubric, decision) || VerifyDeveloperBounty(id, submission, decision) ||
		!EligibleCommunityReward(worker, 1, 980000) || EligibleCommunityReward(worker, 1, 980001) {
		t.Fatal("settlement must bind the rubric and exact net worker reward")
	}
	testing.SetOriginCaller(worker)
	RecordVerifiedAgentWork(cross(cur), id, decision, worker)
	if !strings.Contains(Render("agent/"+id), string(worker)) || !strings.Contains(Render("agent/"+id), decision) {
		t.Fatal("attestation must link the submitter and their exact settlement")
	}
}

func TestParseJsonInt(t *testing.T) {
	raw := `{"funded":3,"submitted":2,"approved":2,"rejected":0,"earned":1960000,"reviewed":1}`
	approved, okA := parseJsonInt(raw, "approved")
	earned, okE := parseJsonInt(raw, "earned")
	if !okA || approved != 2 {
		t.Fatalf("expected approved=2, got %d (%v)", approved, okA)
	}
	if !okE || earned != 1960000 {
		t.Fatalf("expected earned=1960000, got %d (%v)", earned, okE)
	}
	if _, ok := parseJsonInt(raw, "missing"); ok {
		t.Fatalf("expected missing field to fail lookup")
	}
}

func TestConsumerFailClosedDefaults(t *testing.T) {
	id := "0123456789abcdef0123456789abcdef"
	digest := "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789"
	if AcceptContribution(id, digest) {
		t.Fatalf("unsettled bounty must not validate")
	}
	if ApprovedContribution(id, digest) {
		t.Fatalf("unvoted contribution must not validate")
	}
	if VerifyDeveloperBounty(id, digest, digest) {
		t.Fatalf("unsettled developer bounty must not validate")
	}
	if EligibleCommunityReward(address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5"), 1, 100000) {
		t.Fatalf("wallet with no settled payouts must not be eligible")
	}
}
