package proofcircuit

import (
	"chain"
	"chain/banker"
	"strings"
	"testing"
	"time"
)

const poster = address("g1r95r4puygzu4ktlxml797y85mmf367ysflkwxm")
const worker = address("g1dpw937a3552us73u9e4mw6ltuw87ejat8hzmx0")
const testAdmin = address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5")

func TestEscrowTransitions(cur realm, t *testing.T) {
	// Fund the realm as the real transaction handler does before calling Seal.
	realmAddr := chain.PackageAddress("gno.land/r/demo/proofcircuit")
	coins := chain.Coins{{Denom: "ugnot", Amount: 3000000}}
	testing.IssueCoins(realmAddr, coins)
	testing.SetOriginCaller(poster)
	testing.SetOriginSend(chain.Coins{{Denom: "ugnot", Amount: 1000000}})
	now := time.Now().Unix()
	hash := strings.Repeat("a", 64)
	one := strings.Repeat("1", 32)
	two := strings.Repeat("2", 32)
	three := strings.Repeat("3", 32)
	Seal(cross(cur), one, hash, now+60, 1000000)
	Seal(cross(cur), two, hash, now+60, 1000000)
	Seal(cross(cur), three, hash, now+60, 1000000)
	if !strings.Contains(Render("stats"), `"locked":3000000`) {
		t.Fatal("initial escrow invariant")
	}

	testing.SetOriginSend(nil)
	testing.SetOriginCaller(worker)
	SubmitWork(cross(cur), one, hash)
	SubmitWork(cross(cur), two, hash)
	if !strings.Contains(Render("stats"), `"submitted":2`) {
		t.Fatal("two submitted tasks required")
	}

	testing.SetOriginCaller(testAdmin)
	RecordVerdict(cross(cur), one, hash, hash, true, 90)
	if !strings.Contains(Render("task/"+one), `"status":"SETTLED"`) {
		t.Fatal("approval did not settle")
	}
	b := banker.NewReadonlyBanker()
	if b.GetCoins(worker).AmountOf("ugnot") != 980000 {
		t.Fatal("incorrect worker payout")
	}
	if b.GetCoins(testAdmin).AmountOf("ugnot") != 20000 {
		t.Fatal("incorrect fee")
	}
	if b.GetCoins(realmAddr).AmountOf("ugnot") != 2000000 {
		t.Fatal("escrow balance after approval")
	}

	reviewer := address("g10aemzp43red4jr8j2074a4s2vyq06az7t9qg0j")
	SetReviewer(cross(cur), reviewer, true)
	RecordHold(cross(cur), two, hash, hash)
	if !strings.Contains(Render("task/"+two), `"status":"HELD"`) {
		t.Fatal("referral did not hold")
	}
	testing.SetOriginCaller(reviewer)
	RecordVerdict(cross(cur), two, hash, hash, false, 100)
	if b.GetCoins(poster).AmountOf("ugnot") != 1000000 {
		t.Fatal("incorrect refund")
	}

	context := testing.GetContext()
	context.Time = time.Unix(now+61, 0)
	context.CurrentRealm = testing.NewUserRealm(poster)
	context.OriginCaller = poster
	testing.SetContext(context)
	testing.SetRealm(testing.NewUserRealm(poster))
	Reclaim(cross(cur), three)
	if b.GetCoins(poster).AmountOf("ugnot") != 2000000 || b.GetCoins(realmAddr).AmountOf("ugnot") != 0 {
		t.Fatal("expiry refund must return the remaining escrow")
	}
	if !strings.Contains(Render("stats"), `"locked":0`) {
		t.Fatal("no locked balance after settlement and refunds")
	}
}

func setTestActor(actor address, at int64) {
	context := testing.GetContext()
	context.Time = time.Unix(at, 0)
	context.CurrentRealm = testing.NewUserRealm(actor)
	context.OriginCaller = actor
	testing.SetContext(context)
	testing.SetRealm(testing.NewUserRealm(actor))
	testing.SetOriginSend(nil)
}

func TestReviewAuthoritySurvivesRotation(cur realm, t *testing.T) {
	now := time.Now().Unix()
	id, digest := strings.Repeat("1e", 16), strings.Repeat("af", 32)
	newVerifier := address("g10aemzp43red4jr8j2074a4s2vyq06az7t9qg0j")
	nextFee := address("g1p2uwu52gxd58ex9xmxrhgk493vp0g7k3h9w99a")
	independent := address("g1e7y5r0f6f5xsapgd0d4wkqgzs4630t969r4jv0")
	coins := chain.Coins{{Denom: "ugnot", Amount: 100}}
	testing.IssueCoins(chain.PackageAddress(packagePath), coins)
	setTestActor(testAdmin, now)
	for _, member := range []address{testAdmin, newVerifier, nextFee, independent} {
		SetReviewer(cross(cur), member, true)
	}
	setTestActor(poster, now)
	testing.SetOriginSend(coins)
	SealWithChallenge(cross(cur), id, digest, now+60, 100)
	setTestActor(worker, now)
	SubmitWork(cross(cur), id, digest)
	task := lookup(id)
	if independentHolder(independent, task) {
		t.Fatal("a single reviewer must not preempt a challengeable proposal")
	}
	setTestActor(testAdmin, now)
	RecordHold(cross(cur), id, digest, digest)
	SetOperators(cross(cur), newVerifier, nextFee)
	if independentReviewer(testAdmin, task) || independentReviewer(newVerifier, task) ||
		independentReviewer(nextFee, task) || !independentReviewer(independent, task) {
		t.Fatal("original holder, rotated verifier and fee wallet must remain excluded")
	}
	before := banker.NewReadonlyBanker().GetCoins(nextFee).AmountOf("ugnot")
	setTestActor(independent, now+1)
	RecordVerdict(cross(cur), id, digest, digest, true, 100)
	if !VerifyDelivery(id, digest, worker) || banker.NewReadonlyBanker().GetCoins(nextFee).AmountOf("ugnot")-before != 2 {
		t.Fatal("an independent signer can settle with exact fees after rotation")
	}
	setTestActor(testAdmin, now+2)
	SetOperators(cross(cur), testAdmin, testAdmin)
}

func TestVerifierQuorumAgreementConservesEscrow(cur realm, t *testing.T) {
	now := time.Now().Unix()
	members := []address{
		address("g10aemzp43red4jr8j2074a4s2vyq06az7t9qg0j"),
		address("g1p2uwu52gxd58ex9xmxrhgk493vp0g7k3h9w99a"),
		address("g1e7y5r0f6f5xsapgd0d4wkqgzs4630t969r4jv0"),
	}
	id := "ae" + strings.Repeat("8", 30)
	digest := strings.Repeat("b", 64)
	realmAddress := chain.PackageAddress(packagePath)
	b := banker.NewReadonlyBanker()
	before := b.GetCoins(worker).AmountOf("ugnot")
	fee := b.GetCoins(testAdmin).AmountOf("ugnot")
	escrowBefore := b.GetCoins(realmAddress).AmountOf("ugnot")
	testing.IssueCoins(realmAddress, chain.Coins{{Denom: "ugnot", Amount: 1000000}})
	setTestActor(testAdmin, now)
	for _, member := range members {
		SetQuorumVerifier(cross(cur), member, true)
		SetReviewer(cross(cur), member, true)
	}
	setTestActor(poster, now)
	testing.SetOriginSend(chain.Coins{{Denom: "ugnot", Amount: 1000000}})
	SealWithQuorum(cross(cur), id, digest, now+600, 1000000,
		string(members[0])+","+string(members[1])+","+string(members[2]), 2, 21600)
	setTestActor(worker, now)
	SubmitWork(cross(cur), id, digest)
	setTestActor(members[0], now+10)
	CastVerifierVote(cross(cur), id, digest, strings.Repeat("c", 64), true, 91)
	if lookup(id).status != "SUBMITTED" || canReferQuorum(lookup(id), now+10) {
		t.Fatal("one vote must leave escrow pending")
	}
	setTestActor(members[1], now+20)
	CastVerifierVote(cross(cur), id, digest, strings.Repeat("d", 64), false, 92)
	setTestActor(members[2], now+30)
	CastVerifierVote(cross(cur), id, digest, strings.Repeat("e", 64), true, 89)
	task := lookup(id)
	if task.status != "PROPOSED" || task.confidence != 89 || task.challengeUntil != now+30+21600 ||
		canFinalize(task, task.proposedHash, now+21600) || independentReviewer(members[0], task) ||
		b.GetCoins(realmAddress).AmountOf("ugnot")-escrowBefore != 1000000 {
		t.Fatal("quorum must bind evidence, conservative confidence and the full challenge window")
	}
	setTestActor(worker, now+30+21600)
	FinalizeVerdict(cross(cur), id, task.proposedHash)
	if task.status != "SETTLED" || task.method != "quorum" || b.GetCoins(worker).AmountOf("ugnot")-before != 980000 ||
		b.GetCoins(testAdmin).AmountOf("ugnot")-fee != 20000 || b.GetCoins(realmAddress).AmountOf("ugnot") != escrowBefore {
		t.Fatal("verified quorum must conserve escrow and apply the standard fee")
	}
}

func TestVerifierQuorumConflictAndDeadline(cur realm, t *testing.T) {
	now := time.Now().Unix()
	a := address("g10aemzp43red4jr8j2074a4s2vyq06az7t9qg0j")
	b := address("g1p2uwu52gxd58ex9xmxrhgk493vp0g7k3h9w99a")
	c := address("g1e7y5r0f6f5xsapgd0d4wkqgzs4630t969r4jv0")
	independent := address("g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda")
	realmAddress := chain.PackageAddress(packagePath)
	coins := chain.Coins{{Denom: "ugnot", Amount: 1000000}}
	digest := strings.Repeat("b", 64)
	ids := []string{"be" + strings.Repeat("8", 30), "ce" + strings.Repeat("8", 30)}
	setTestActor(testAdmin, now)
	for _, member := range []address{a, b, c} {
		SetQuorumVerifier(cross(cur), member, true)
	}
	SetReviewer(cross(cur), independent, true)
	for _, id := range ids {
		testing.IssueCoins(realmAddress, coins)
		setTestActor(poster, now)
		testing.SetOriginSend(coins)
		SealWithQuorum(cross(cur), id, digest, now+900, 1000000, string(a)+","+string(b)+","+string(c), 3, 86400)
		setTestActor(worker, now)
		SubmitWork(cross(cur), id, digest)
	}
	setTestActor(a, now+20)
	CastVerifierVote(cross(cur), ids[0], digest, digest, false, 82)
	setTestActor(b, now+30)
	CastVerifierVote(cross(cur), ids[0], digest, digest, true, 90)
	if !canReferQuorum(lookup(ids[0]), now+30) || canReferQuorum(lookup(ids[1]), now+30) {
		t.Fatal("conflicting unanimity must be referred without expiring an unaffected vote")
	}
	setTestActor(worker, now+35)
	ReferVerifierQuorum(cross(cur), ids[0])
	if GetBountyStatus(ids[0]) != "HELD" || lookup(ids[0]).hold == "" {
		t.Fatal("quorum disagreement must freeze escrow for review")
	}
	setTestActor(independent, now+40)
	RecordVerdict(cross(cur), ids[0], digest, digest, false, 100)
	if GetBountyStatus(ids[0]) != "REFUNDED" {
		t.Fatal("independent rejection must refund")
	}
	setTestActor(poster, now+challengeWindow)
	ReferVerifierQuorum(cross(cur), ids[1])
	if GetBountyStatus(ids[1]) != "HELD" {
		t.Fatal("quorum timeout must preserve escrow for independent review")
	}
	setTestActor(poster, now+900+grace)
	Reclaim(cross(cur), ids[1])
	if GetBountyStatus(ids[1]) != "REFUNDED" {
		t.Fatal("poster must have a safe expiry exit")
	}
}

func TestReservedWorkAndRevisionConserveEscrow(cur realm, t *testing.T) {
	now := time.Now().Unix()
	rule := strings.Repeat("a", 64)
	initial := strings.Repeat("b", 64)
	latest := strings.Repeat("c", 64)
	reason := strings.Repeat("d", 64)
	id := strings.Repeat("9", 32)
	other := address("g1p2uwu52gxd58ex9xmxrhgk493vp0g7k3h9w99a")
	reviewer := address("g10aemzp43red4jr8j2074a4s2vyq06az7t9qg0j")
	b := banker.NewReadonlyBanker()
	initialWallet := b.GetCoins(worker).AmountOf("ugnot")
	realmAddr := chain.PackageAddress(packagePath)
	testing.IssueCoins(realmAddr, chain.Coins{{Denom: "ugnot", Amount: 1000000}})
	setTestActor(testAdmin, now)
	SetReviewer(cross(cur), reviewer, true)
	setTestActor(poster, now)
	testing.SetOriginSend(chain.Coins{{Denom: "ugnot", Amount: 1000000}})
	SealWorkflow(cross(cur), id, rule, now+600, 1000000, "selection", 1, now+5000, "evidence", "")
	setTestActor(worker, now)
	ApplyForBounty(cross(cur), id, reason)
	if canSubmitForWorkflow(lookup(id).workflow, worker, now) {
		t.Fatal("application alone cannot submit work")
	}
	setTestActor(poster, now)
	AssignWorker(cross(cur), id, worker, now+300)
	setTestActor(worker, now)
	AcceptAssignment(cross(cur), id)
	if canCancel(lookup(id), poster, now) || canSubmitForWorkflow(lookup(id).workflow, other, now) ||
		canSubmitForWorkflow(lookup(id).workflow, worker, now+300) {
		t.Fatal("accepted assignment must be exclusive, protected and time-limited")
	}
	setTestActor(worker, now)
	SubmitWork(cross(cur), id, initial)
	setTestActor(testAdmin, now)
	RecordHold(cross(cur), id, initial, reason)
	setTestActor(reviewer, now)
	RequestRevision(cross(cur), id, initial, "evidence", reason)
	if !revisionPending(lookup(id).workflow) {
		t.Fatal("revision request must be pending before receiving new work")
	}
	setTestActor(worker, now+400)
	SubmitRevision(cross(cur), id, latest)
	setTestActor(reviewer, now+500)
	RecordVerdict(cross(cur), id, latest, rule, true, 100)
	if !strings.Contains(QueryWorkflow(id), initial) || !strings.Contains(QueryWorkflow(id), latest) ||
		b.GetCoins(worker).AmountOf("ugnot")-initialWallet != 980000 || b.GetCoins(realmAddr).AmountOf("ugnot") != 0 {
		t.Fatal("revisions must preserve earlier evidence and pay once")
	}
}

func TestExactTeamSplitAndIndependentReview(cur realm, t *testing.T) {
	now := time.Now().Unix()
	digest := strings.Repeat("a", 64)
	id := strings.Repeat("8", 32)
	partner := address("g1p2uwu52gxd58ex9xmxrhgk493vp0g7k3h9w99a")
	b := banker.NewReadonlyBanker()
	first := b.GetCoins(worker).AmountOf("ugnot")
	second := b.GetCoins(partner).AmountOf("ugnot")
	fee := b.GetCoins(testAdmin).AmountOf("ugnot")
	realmAddr := chain.PackageAddress(packagePath)
	testing.IssueCoins(realmAddr, chain.Coins{{Denom: "ugnot", Amount: 1000001}})
	setTestActor(testAdmin, now)
	SetReviewer(cross(cur), partner, true)
	setTestActor(poster, now)
	testing.SetOriginSend(chain.Coins{{Denom: "ugnot", Amount: 1000001}})
	head := string(worker) + ":501000,"
	SealWorkflow(cross(cur), id, digest, now+600, 1000001, "team", 0, 0, "", head+string(partner)+":479001")
	if canSubmitForWorkflow(lookup(id).workflow, partner, now) || independentHolder(partner, lookup(id)) {
		t.Fatal("the non-lead beneficiary cannot submit or review the team’s work")
	}
	setTestActor(partner, now)
	SetTeamAcceptance(cross(cur), id, true)
	setTestActor(worker, now)
	SetTeamAcceptance(cross(cur), id, true)
	if canCancel(lookup(id), poster, now) {
		t.Fatal("the poster cannot cancel a fully accepted team’s escrow")
	}
	SubmitWork(cross(cur), id, digest)
	setTestActor(testAdmin, now)
	RecordVerdict(cross(cur), id, digest, digest, true, 100)
	if !VerifyDelivery(id, digest, worker) || VerifyDelivery(id, digest, partner) ||
		VerifyDelivery(id, strings.Repeat("e", 64), worker) {
		t.Fatal("only the settled submitter and exact verdict can attest delivery")
	}
	if b.GetCoins(worker).AmountOf("ugnot")-first != 501000 || b.GetCoins(partner).AmountOf("ugnot")-second != 479001 ||
		b.GetCoins(testAdmin).AmountOf("ugnot")-fee != 20000 || b.GetCoins(realmAddr).AmountOf("ugnot") != 0 {
		t.Fatal("team allocation must conserve every micro-GNOT")
	}
}

func TestProjectMilestones(cur realm, t *testing.T) {
	now := time.Now().Unix()
	projectID := strings.Repeat("a", 32)
	first := strings.Repeat("b", 32)
	second := strings.Repeat("c", 32)
	digest := strings.Repeat("a", 64)
	plan := first + ":" + digest + ":" + number(now+60) + ":1000000," +
		second + ":" + digest + ":" + number(now+120) + ":1000000"
	realmAddr := chain.PackageAddress(packagePath)
	b := banker.NewReadonlyBanker()
	initialWorker := b.GetCoins(worker).AmountOf("ugnot")
	testing.IssueCoins(realmAddr, chain.Coins{{Denom: "ugnot", Amount: 2000000}})
	setTestActor(poster, now)
	testing.SetOriginSend(chain.Coins{{Denom: "ugnot", Amount: 2000000}})
	SealProject(cross(cur), projectID, plan, true, false)
	if !milestoneOpen(lookup(first)) || milestoneOpen(lookup(second)) || VerifySettlement(first, digest) {
		t.Fatal("sequential project must wait for the previous payout")
	}
	setTestActor(worker, now)
	SubmitWork(cross(cur), first, digest)
	setTestActor(verifier, now)
	RecordVerdict(cross(cur), first, digest, digest, true, 100)
	if !milestoneOpen(lookup(second)) || !VerifySettlement(first, digest) ||
		ReadProofCommitment(first, "verdict") != digest || GetBountyStatus(first) != "SETTLED" ||
		b.GetCoins(realmAddr).AmountOf("ugnot") != 1000000 || b.GetCoins(worker).AmountOf("ugnot")-initialWorker != 980000 {
		t.Fatal("partial settlement must conserve the second milestone")
	}
	setTestActor(poster, now)
	CancelBounty(cross(cur), second)
	if b.GetCoins(realmAddr).AmountOf("ugnot") != 0 ||
		!strings.Contains(QueryMilestones(projectID), second) ||
		!strings.Contains(Render("project/"+projectID), "980000 paid · 20000 fees · 1000000 refunded") {
		t.Fatal("native project report must reflect the payout, fee and refund")
	}
}

func TestParallelProjectConservationAtExpiry(cur realm, t *testing.T) {
	now := time.Now().Unix()
	projectID := strings.Repeat("14", 16)
	first, second := strings.Repeat("15", 16), strings.Repeat("16", 16)
	rule := strings.Repeat("17", 32)
	plan := first + ":" + rule + ":" + number(now+120) + ":49," +
		second + ":" + rule + ":" + number(now+60) + ":51"
	realmAddr := chain.PackageAddress(packagePath)
	b := banker.NewReadonlyBanker()
	posterStart, workerStart := b.GetCoins(poster).AmountOf("ugnot"), b.GetCoins(worker).AmountOf("ugnot")
	feeStart, realmStart := b.GetCoins(testAdmin).AmountOf("ugnot"), b.GetCoins(realmAddr).AmountOf("ugnot")
	paidStart, feeTotal, refundTotal, lockedStart := paid, fees, refunded, locked
	coins := chain.Coins{{Denom: "ugnot", Amount: 100}}
	testing.IssueCoins(realmAddr, coins)
	setTestActor(poster, now)
	testing.SetOriginSend(coins)
	SealProject(cross(cur), projectID, plan, false, false)
	setTestActor(worker, now+59)
	SubmitWork(cross(cur), second, rule)
	setTestActor(testAdmin, now+60)
	RecordVerdict(cross(cur), second, rule, rule, true, 70)
	if !VerifyDelivery(second, rule, worker) || locked-lockedStart != 49 {
		t.Fatal("independent second milestone must settle without releasing the first")
	}
	setTestActor(poster, now+120)
	Reclaim(cross(cur), first)
	if VerifyDelivery(first, rule, worker) || b.GetCoins(realmAddr).AmountOf("ugnot") != realmStart ||
		b.GetCoins(poster).AmountOf("ugnot")-posterStart != 49 || b.GetCoins(testAdmin).AmountOf("ugnot")-feeStart != 1 ||
		b.GetCoins(worker).AmountOf("ugnot")-workerStart != 50 || paid-paidStart != 50 || fees-feeTotal != 1 ||
		refunded-refundTotal != 49 || locked != lockedStart {
		t.Fatal("payout + rounded fee + expiry refund must conserve the complete milestone deposit")
	}
}

func TestPermissionedPanelResolvesWithCommitReveal(cur realm, t *testing.T) {
	id := strings.Repeat("7", 32)
	digest := strings.Repeat("a", 64)
	reason := strings.Repeat("b", 64)
	nonce := strings.Repeat("c", 32)
	first := address("g10aemzp43red4jr8j2074a4s2vyq06az7t9qg0j")
	second := address("g1p2uwu52gxd58ex9xmxrhgk493vp0g7k3h9w99a")
	third := address("g1e7y5r0f6f5xsapgd0d4wkqgzs4630t969r4jv0")
	now := time.Now().Unix()
	realmAddr := chain.PackageAddress(packagePath)
	b := banker.NewReadonlyBanker()
	testing.IssueCoins(realmAddr, chain.Coins{{Denom: "ugnot", Amount: 1000000}})
	before := b.GetCoins(worker).AmountOf("ugnot")
	setTestActor(testAdmin, now)
	SetReviewer(cross(cur), first, true)
	SetReviewer(cross(cur), second, true)
	SetReviewer(cross(cur), third, true)
	setTestActor(poster, now)
	testing.SetOriginSend(chain.Coins{{Denom: "ugnot", Amount: 1000000}})
	SealWithPanel(cross(cur), id, digest, now+600, 1000000, string(first)+","+string(second)+","+string(third), 2)
	if !strings.Contains(Render("config"), `"panelCommitSeconds":300}`) ||
		!strings.Contains(QueryDisputeStatus(id), `"commitSeconds":300,"commitUntil":0,`) {
		t.Fatal("the five-minute duration must be visible before a dispute")
	}
	setTestActor(worker, now)
	SubmitWork(cross(cur), id, digest)
	setTestActor(verifier, now)
	RecordVerdict(cross(cur), id, digest, digest, false, 95)
	if lookup(id).challengeUntil != now+86400 {
		t.Fatal("the full 24-hour challenge window must be preserved")
	}
	now += 31
	setTestActor(worker, now)
	OpenDispute(cross(cur), id, digest, reason)
	current := lookup(id)
	cutoff := now + 300
	if current.panel.commitUntil != cutoff || !strings.Contains(Render("panel/"+id), `"commitSeconds":300,"commitUntil":`+number(cutoff)+",") {
		t.Fatal("the commit window must start when the dispute opens")
	}
	if canReviewPanel(current, worker, now) || canReviewPanel(current, verifier, now) ||
		canReviewPanel(current, first, current.deadline+grace) {
		t.Fatal("late or interested votes cannot be admitted")
	}
	setTestActor(first, now)
	CommitPanelVote(cross(cur), id, panelVoteDigest(current, first, true, digest, nonce))
	setTestActor(second, cutoff-1)
	CommitPanelVote(cross(cur), id, panelVoteDigest(current, second, true, digest, nonce))
	if canRevealPanel(current, second, cutoff-1) || !canCommitPanel(current, third, cutoff-1) ||
		canCommitPanel(current, third, cutoff) || canRevealPanel(current, second, current.deadline+grace) {
		t.Fatal("commits must close exactly when reveals open, with no overlap")
	}
	if b.GetCoins(realmAddr).AmountOf("ugnot") != 1000000 {
		t.Fatal("commitments cannot settle escrow")
	}
	setTestActor(first, cutoff)
	RevealPanelVote(cross(cur), id, true, digest, nonce)
	if GetBountyStatus(id) != "DISPUTED" || b.GetCoins(realmAddr).AmountOf("ugnot") != 1000000 {
		t.Fatal("one revealed vote cannot settle a two-vote quorum")
	}
	setTestActor(second, cutoff)
	RevealPanelVote(cross(cur), id, true, digest, nonce)
	if GetBountyStatus(id) != "SETTLED" || lookup(id).method != "panel" || b.GetCoins(realmAddr).AmountOf("ugnot") != 0 ||
		b.GetCoins(worker).AmountOf("ugnot")-before != 980000 || !strings.Contains(Render("panelverdict/"+id), string(second)) {
		t.Fatal("authorized majority must settle exactly once and publish its transcript")
	}
}

func TestChallengeRetainsEscrowAndIndependentReviewerResolves(cur realm, t *testing.T) {
	id := strings.Repeat("d", 32)
	digest := strings.Repeat("a", 64)
	decision := strings.Repeat("b", 64)
	challenge := strings.Repeat("c", 64)
	review := strings.Repeat("d", 64)
	outsider := address("g10aemzp43red4jr8j2074a4s2vyq06az7t9qg0j")
	now := time.Now().Unix()
	realmAddr := chain.PackageAddress(packagePath)
	testing.IssueCoins(realmAddr, chain.Coins{{Denom: "ugnot", Amount: 1000000}})
	b := banker.NewReadonlyBanker()
	initialWorker := b.GetCoins(worker).AmountOf("ugnot")
	initialEarned := wallet(worker).earned
	initialWins := wallet(worker).disputesWon
	setTestActor(poster, now)
	testing.SetOriginSend(chain.Coins{{Denom: "ugnot", Amount: 1000000}})
	SealWithChallenge(cross(cur), id, digest, now+600, 1000000)
	setTestActor(worker, now)
	SubmitWork(cross(cur), id, digest)
	setTestActor(testAdmin, now)
	SetReviewer(cross(cur), testAdmin, true)
	SetReviewer(cross(cur), outsider, true)
	RecordVerdict(cross(cur), id, digest, decision, false, 98)
	if lookup(id).status != "PROPOSED" || b.GetCoins(realmAddr).AmountOf("ugnot") != 1000000 {
		t.Fatal("proposal must preserve escrow")
	}
	if canFinalize(lookup(id), decision, now) || canChallenge(lookup(id), poster, decision, now) {
		t.Fatal("premature settlement or a challenge by the winning party")
	}
	setTestActor(worker, now)
	OpenDispute(cross(cur), id, decision, challenge)
	if canChallenge(lookup(id), worker, decision, now) || canFinalize(lookup(id), decision, now+challengeWindow) ||
		independentReviewer(testAdmin, lookup(id)) {
		t.Fatal("duplicate challenge, bypassed review or original verifier conflict")
	}
	setTestActor(outsider, now+challengeWindow)
	RecordVerdict(cross(cur), id, digest, review, true, 100)
	if lookup(id).status != "SETTLED" || b.GetCoins(worker).AmountOf("ugnot")-initialWorker != 980000 ||
		b.GetCoins(realmAddr).AmountOf("ugnot") != 0 {
		t.Fatal("independent payout must conserve escrow")
	}
	if !strings.Contains(Render("bounty/"+id), challenge) ||
		!strings.Contains(Render("wallet/"+string(worker)), number(initialEarned+980000)+" ugnot earned") ||
		wallet(worker).disputesWon != initialWins+1 {
		t.Fatal("native pages must report genuine challenge and payout data")
	}
}

func TestCancellationAndUnchallengedFinalization(cur realm, t *testing.T) {
	first := strings.Repeat("e", 32)
	second := strings.Repeat("f", 32)
	digest := strings.Repeat("a", 64)
	now := time.Now().Unix()
	realmAddr := chain.PackageAddress(packagePath)
	testing.IssueCoins(realmAddr, chain.Coins{{Denom: "ugnot", Amount: 2000000}})
	setTestActor(poster, now)
	testing.SetOriginSend(chain.Coins{{Denom: "ugnot", Amount: 1000000}})
	SealWithChallenge(cross(cur), first, digest, now+600, 1000000)
	SealWithChallenge(cross(cur), second, digest, now+600, 1000000)
	setTestActor(worker, now)
	if canCancel(lookup(first), worker, now) {
		t.Fatal("non-poster cancellation")
	}
	SubmitWork(cross(cur), second, digest)
	setTestActor(poster, now)
	if canCancel(lookup(second), poster, now) {
		t.Fatal("submitted bounty cancellation")
	}
	CancelBounty(cross(cur), first)
	if canCancel(lookup(first), poster, now) {
		t.Fatal("duplicate cancellation")
	}
	setTestActor(testAdmin, now)
	RecordVerdict(cross(cur), second, digest, digest, false, 98)
	setTestActor(worker, now+challengeWindow)
	if canChallenge(lookup(second), worker, digest, now+challengeWindow) {
		t.Fatal("late challenge")
	}
	FinalizeVerdict(cross(cur), second, digest)
	if canFinalize(lookup(second), digest, now+challengeWindow) {
		t.Fatal("duplicate finalization")
	}
	if lookup(first).method != "cancel" || lookup(second).status != "REFUNDED" ||
		banker.NewReadonlyBanker().GetCoins(realmAddr).AmountOf("ugnot") != 0 {
		t.Fatal("cancellation and final rejection must each return exact escrow once")
	}
}
