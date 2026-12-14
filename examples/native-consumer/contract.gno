package circuitconsumer

import (
	"chain"
	"chain/runtime"
	"chain/runtime/unsafe"
	"strconv"
	"strings"

	"gno.land/r/demo/proofcircuit"
)

const bootstrap = address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5")

var (
	committee    = make(map[address]bool)
	initialized  bool
	decisions    = make(map[string]*contribution)
	agentWorkLog = make(map[string]*agentAttestation)
)

type contribution struct {
	verdict string
	votes   map[address]bool
	count   int
}

type agentAttestation struct {
	bountyID string
	agent    address
	verdict  string
	recorded bool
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

// VoteContribution records DAO committee approval for an already settled Rubric bounty.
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

// AcceptContribution checks whether Rubric settled the target bounty under the given verdict hash.
func AcceptContribution(id, verdict string) bool {
	return proofcircuit.VerifySettlement(id, verdict)
}

// VerifyDeveloperBounty validates both the sealed rubric commitment and confirmed settlement verdict hash.
func VerifyDeveloperBounty(bountyID, rubricHash, verdictHash string) bool {
	return proofcircuit.VerifySettlement(bountyID, verdictHash) &&
		proofcircuit.ReadProofCommitment(bountyID, "rubric") == rubricHash
}

// RecordVerifiedAgentWork anchors downstream proof that an agent delivered a confirmed Rubric payout.
func RecordVerifiedAgentWork(cur realm, bountyID, verdictHash string, agent address) {
	runtime.AssertOriginCall()
	if len(unsafe.OriginSend()) != 0 || !agent.IsValid() ||
		!proofcircuit.VerifySettlement(bountyID, verdictHash) ||
		proofcircuit.GetWalletReputation(agent) == "null" {
		panic("verified agent work requires settled bounty and recorded agent reputation")
	}
	if agentWorkLog[bountyID] != nil {
		panic("agent work already attested for bounty")
	}
	agentWorkLog[bountyID] = &agentAttestation{
		bountyID: bountyID,
		agent:    agent,
		verdict:  verdictHash,
		recorded: true,
	}
	chain.Emit("VerifiedAgentWork", "bounty", bountyID, "agent", string(agent), "verdict", verdictHash)
}

// parseJsonInt extracts a non-negative integer field value from compact JSON emitted by proofcircuit.
func parseJsonInt(raw, field string) (int64, bool) {
	key := `"` + field + `":`
	idx := strings.Index(raw, key)
	if idx < 0 {
		return 0, false
	}
	rest := raw[idx+len(key):]
	end := strings.IndexAny(rest, ",}")
	if end < 0 {
		return 0, false
	}
	val, err := strconv.ParseInt(rest[:end], 10, 64)
	if err != nil {
		return 0, false
	}
	return val, true
}

// EligibleCommunityReward checks on-chain Rubric reputation thresholds for downstream reward distribution.
func EligibleCommunityReward(account address, minApproved, minEarnedUgnot int64) bool {
	if !account.IsValid() || minApproved < 0 || minEarnedUgnot < 0 {
		return false
	}
	rep := proofcircuit.GetWalletReputation(account)
	if rep == "null" {
		return false
	}
	approved, okA := parseJsonInt(rep, "approved")
	earned, okE := parseJsonInt(rep, "earned")
	return okA && okE && approved >= minApproved && earned >= minEarnedUgnot
}

func Render(path string) string {
	if path == "stats" {
		return proofcircuit.GetProtocolStats()
	}
	if len(path) == 6+32 && path[:6] == "voted/" {
		record := decisions[path[6:]]
		if record != nil && record.count >= 2 {
			return `"` + record.verdict + `"`
		}
		return "null"
	}
	if strings.HasPrefix(path, "agent/") {
		id := strings.TrimPrefix(path, "agent/")
		rec := agentWorkLog[id]
		if rec == nil {
			return "null"
		}
		return `{"bounty":` + strconv.Quote(rec.bountyID) + `,"agent":` + strconv.Quote(string(rec.agent)) +
			`,"verdict":` + strconv.Quote(rec.verdict) + `}`
	}
	if strings.HasPrefix(path, "eligibility/") {
		acct := address(strings.TrimPrefix(path, "eligibility/"))
		return strconv.FormatBool(EligibleCommunityReward(acct, 1, 100000))
	}
	return proofcircuit.QueryBounty(path)
}
