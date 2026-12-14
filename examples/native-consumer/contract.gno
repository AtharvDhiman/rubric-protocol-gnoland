package circuitconsumer

import (
	"chain"
	"chain/runtime"
	"chain/runtime/unsafe"

	"gno.land/r/demo/proofcircuit"
)

const bootstrap = address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5")

var (
	committee   = make(map[address]bool)
	initialized bool
	decisions   = make(map[string]*contribution)
)

type contribution struct {
	verdict string
	votes   map[address]bool
	count   int
}

// Configure once. The committee approves contribution records without custody of escrow.
func InitializeCommittee(cur realm, first, second address) {
	runtime.AssertOriginCall()
	if initialized || cur.Previous().Address() != bootstrap || len(unsafe.OriginSend()) != 0 ||
		!first.IsValid() || !second.IsValid() || first == second || first == bootstrap || second == bootstrap ||
		first == cur.Address() || second == cur.Address() {
		panic("committee configuration rejected")
	}
	initialized = true
	committee[bootstrap], committee[first], committee[second] = true, true, true
}

func VoteContribution(cur realm, id, verdict string) {
	runtime.AssertOriginCall()
	voter := cur.Previous().Address()
	if !committee[voter] || len(unsafe.OriginSend()) != 0 || !proofcircuit.VerifySettlement(id, verdict) {
		panic("vote requires a committee member and confirmed Rubric settlement")
	}
	record := decisions[id]
	if record == nil {
		record = &contribution{verdict: verdict, votes: make(map[address]bool)}
		decisions[id] = record
	}
	if record.verdict != verdict || record.votes[voter] || record.count >= 2 {
		panic("duplicate or closed vote")
	}
	record.votes[voter] = true
	record.count++
	if record.count == 2 {
		chain.Emit("ConfirmContribution", "id", id, "verdict", verdict)
	}
}

func ApprovedContribution(id, verdict string) bool {
	record := decisions[id]
	return record != nil && record.verdict == verdict && record.count >= 2
}

// Read a settlement before granting a downstream entitlement. Application-specific
// write authorization belongs in the consuming realm.
func AcceptContribution(id, verdict string) bool {
	return proofcircuit.VerifySettlement(id, verdict)
}

func Render(path string) string {
	if path == "stats" {
		return proofcircuit.GetProtocolStats()
	}
	if len(path) == 6+32 && path[:6] == "voted/" {
		record := decisions[path[6:]]
		if record != nil && record.count >= 2 {
			return "\"" + record.verdict + "\""
		}
		return "null"
	}
	return proofcircuit.QueryBounty(path)
}
