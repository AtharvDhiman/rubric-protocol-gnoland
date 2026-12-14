package circuitconsumer

import (
	"testing"
)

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
