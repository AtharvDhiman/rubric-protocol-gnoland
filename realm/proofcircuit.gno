package proofcircuit

import (
	"chain"
	"chain/banker"
	"chain/runtime"
	"chain/runtime/unsafe"
	"crypto/sha256"
	"encoding/hex"
	"strconv"
	"strings"
	"time"
)

const (
	feeBPS          = 200
	absoluteCap     = 1000000000
	maxWindow       = 30 * 24 * 60 * 60
	grace           = 7 * 24 * 60 * 60
	pageSize        = 12
	challengeWindow = 24 * 60 * 60
	panelCommitTime = 12 * 60 * 60
	maxInt64        = 9223372036854775807
)

// Deployment replaces this constant with the deploying namespace's address.
const bootstrapAdmin = "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5"
const packagePath = "gno.land/r/demo/proofcircuit"

var (
	admin              = address(bootstrapAdmin)
	verifier           = admin
	feeRecipient       = admin
	reviewers          = make(map[address]bool)
	capAmount    int64 = 50000000
	paused       bool

	tasks                                                                                           = make(map[string]*task)
	projects                                                                                        = make(map[string]*project)
	wallets                                                                                         = make(map[address]*walletStats)
	order                                                                                           []string
	openCount, submittedCount, heldCount, proposedCount, disputedCount, settledCount, refundedCount int64
	locked, paid, refunded, fees                                                                    int64
)

type task struct {
	id, rubric, submission, hold, reasoning string
	poster, worker, rulingSigner            address
	bounty, deadline, decidedAt, confidence int64
	status, method                          string
	challenge                               bool
	challengeUntil                          int64
	proposedHash, disputeHash               string
	proposedSigner, challenger, autoHolder  address
	proposedApproved                        bool
	project                                 string
	sequence                                int
	panel                                   *reviewPanel
}

type reviewPanel struct {
	members     []address
	quorum      int
	commitUntil int64
	votes       map[address]*reviewVote
	decision    string
}

type reviewVote struct {
	commit, evidence string
	approved         bool
}

type project struct {
	ids        []string
	sequential bool
	total      int64
}

type walletStats struct {
	posted, worked, approved, rejected, refunds, disputed, evaluated, reviewed, overturned int64
	fundedAndSettled, disputesWon, evaluationsReviewed                                     int64
	earned, spent                                                                          int64
}

func SetOperators(cur realm, nextVerifier, nextFee address) {
	runtime.AssertOriginCall()
	onlyAdmin(cur)
	requireAccount(nextVerifier, cur.Address())
	requireAccount(nextFee, cur.Address())
	verifier, feeRecipient = nextVerifier, nextFee
}

func SetReviewer(cur realm, account address, enabled bool) {
	runtime.AssertOriginCall()
	onlyAdmin(cur)
	requireAccount(account, cur.Address())
	reviewers[account] = enabled
}

func SetLimits(cur realm, amount int64, pauseNewTasks bool) {
	runtime.AssertOriginCall()
	onlyAdmin(cur)
	if amount < 1 || amount > absoluteCap {
		panic("invalid bounty cap")
	}
	capAmount, paused = amount, pauseNewTasks
}

func Seal(cur realm, id, rubric string, deadline, bounty int64) {
	runtime.AssertOriginCall()
	seal(cur, id, rubric, deadline, bounty, false)
}

func SealWithChallenge(cur realm, id, rubric string, deadline, bounty int64) {
	runtime.AssertOriginCall()
	seal(cur, id, rubric, deadline, bounty, true)
}

// SealWithPanel fixes an allowlisted reviewer panel before accepting escrow.
// The panel resolves contested automated decisions. A normal hold still uses independent review.
func SealWithPanel(cur realm, id, rubric string, deadline, bounty int64, members string, quorum int) {
	runtime.AssertOriginCall()
	poster := cur.Previous().Address()
	if len(members) > 210 {
		panic("invalid reviewer panel")
	}
	parts := strings.Split(members, ",")
	if len(parts) < 3 || len(parts) > 5 || quorum <= len(parts)/2 || quorum > len(parts) {
		panic("panel requires a majority quorum of three to five reviewers")
	}
	panel := &reviewPanel{quorum: quorum, votes: make(map[address]*reviewVote)}
	for _, member := range parts {
		account := address(member)
		if !account.IsValid() || !reviewers[account] || account == poster || account == verifier ||
			account == feeRecipient || inPanel(panel, account) {
			panic("invalid or interested reviewer")
		}
		panel.members = append(panel.members, account)
	}
	seal(cur, id, rubric, deadline, bounty, true)
	tasks[id].panel = panel
}

func inPanel(panel *reviewPanel, account address) bool {
	if panel != nil {
		for _, member := range panel.members {
			if member == account {
				return true
			}
		}
	}
	return false
}

func seal(cur realm, id, rubric string, deadline, bounty int64, challenge bool) {
	validateNewTask(id, rubric, deadline, bounty)
	requireFunding(bounty)
	openTask(cur.Previous().Address(), id, rubric, deadline, bounty, challenge)
}

func validateNewTask(id, rubric string, deadline, bounty int64) {
	now := time.Now().Unix()
	if paused || !validHex(id, 32) || !validHex(rubric, 64) || tasks[id] != nil {
		panic("cannot seal task")
	}
	if deadline <= now || deadline > now+maxWindow {
		panic("deadline must be within the next 30 days")
	}
	if bounty < 1 || bounty > capAmount {
		panic("invalid bounty amount")
	}
}

func requireFunding(bounty int64) {
	sent := unsafe.OriginSend()
	if len(sent) != 1 || sent[0].Denom != "ugnot" || sent[0].Amount != bounty {
		panic("attach the exact bounty in ugnot")
	}
	if locked > maxInt64-bounty {
		panic("escrow accounting limit")
	}
}

func openTask(poster address, id, rubric string, deadline, bounty int64, challenge bool) {
	tasks[id] = &task{id: id, rubric: rubric, poster: poster, bounty: bounty, deadline: deadline, status: "OPEN", challenge: challenge}
	wallet(poster).posted++
	order = append(order, id)
	locked += bounty
	openCount++
	chain.Emit("Seal", "id", id, "rubric", rubric)
}

// SealProject accepts two to six id:rubric:deadline:ugnot rows separated by commas.
// Every milestone has its own commitment, challenge and terminal payment.
func SealProject(cur realm, id, plan string, sequential, challenge bool) {
	runtime.AssertOriginCall()
	poster := cur.Previous().Address()
	if !validHex(id, 32) || projects[id] != nil || len(plan) > 800 {
		panic("invalid or duplicate project")
	}
	rows := strings.Split(plan, ",")
	if len(rows) < 2 || len(rows) > 6 {
		panic("project requires two to six milestones")
	}
	var terms []task
	var ids []string
	total := int64(0)
	var lastDeadline int64
	for _, row := range rows {
		fields := strings.Split(row, ":")
		if len(fields) != 4 {
			panic("invalid milestone row")
		}
		for _, prior := range ids {
			if prior == fields[0] {
				panic("duplicate milestone")
			}
		}
		deadline, deadlineErr := strconv.ParseInt(fields[2], 10, 64)
		reward, rewardErr := strconv.ParseInt(fields[3], 10, 64)
		if deadlineErr != nil || rewardErr != nil || (sequential && deadline <= lastDeadline) {
			panic("invalid milestone amount or deadline")
		}
		validateNewTask(fields[0], fields[1], deadline, reward)
		total += reward
		lastDeadline = deadline
		ids = append(ids, fields[0])
		terms = append(terms, task{id: fields[0], rubric: fields[1], deadline: deadline, bounty: reward})
	}
	if total > capAmount {
		panic("project exceeds bounty cap")
	}
	requireFunding(total)
	projects[id] = &project{ids: ids, sequential: sequential, total: total}
	for index, term := range terms {
		openTask(poster, term.id, term.rubric, term.deadline, term.bounty, challenge)
		tasks[term.id].project = id
		tasks[term.id].sequence = index
	}
	chain.Emit("SealProject", "id", id, "total", number(total))
}

func milestoneOpen(t *task) bool {
	if t.project == "" || t.sequence == 0 {
		return true
	}
	p := projects[t.project]
	return !p.sequential || tasks[p.ids[t.sequence-1]].status == "SETTLED"
}

func SubmitWork(cur realm, id, submission string) {
	runtime.AssertOriginCall()
	caller := actor(cur)
	t := lookup(id)
	if t.status != "OPEN" || t.poster == caller || time.Now().Unix() >= t.deadline ||
		!validHex(submission, 64) || !milestoneOpen(t) || inPanel(t.panel, caller) {
		panic("cannot submit work")
	}
	t.worker, t.submission, t.status = caller, submission, "SUBMITTED"
	wallet(caller).worked++
	openCount--
	submittedCount++
	chain.Emit("SubmitWork", "id", id, "submission", submission)
}

func RecordHold(cur realm, id, submission, reason string) {
	runtime.AssertOriginCall()
	caller := actor(cur)
	t := lookup(id)
	if !independentHolder(caller, t) || t.status != "SUBMITTED" ||
		t.submission != submission || !validHex(reason, 64) || time.Now().Unix() >= t.deadline+grace {
		panic("cannot place a hold")
	}
	t.hold, t.status = reason, "HELD"
	if t.challenge && caller == verifier {
		t.autoHolder = caller
	}
	submittedCount--
	heldCount++
	chain.Emit("RecordHold", "id", id, "reason", reason, "signer", string(caller))
}

func RecordVerdict(cur realm, id, submission, reasoning string, approved bool, confidence int64) {
	runtime.AssertOriginCall()
	caller := actor(cur)
	t := lookup(id)
	ai := t.status == "SUBMITTED" && caller == verifier && caller != t.poster && caller != t.worker
	human := t.status == "HELD" && independentReviewer(caller, t) && confidence == 100
	dispute := t.status == "DISPUTED" && t.panel == nil && independentReviewer(caller, t) && confidence == 100
	if (!ai && !human && !dispute) || t.submission != submission || !validHex(reasoning, 64) ||
		confidence < 0 || confidence > 100 || time.Now().Unix() >= t.deadline+grace {
		panic("cannot record verdict")
	}
	if ai && t.challenge {
		window := int64(challengeWindow)
		if t.panel != nil {
			window += 2 * panelCommitTime
		}
		if confidence < 65 || time.Now().Unix()+window >= t.deadline+grace {
			panic("automatic verdict requires confidence and a full challenge window")
		}
		t.proposedHash, t.proposedSigner, t.proposedApproved = reasoning, caller, approved
		t.challengeUntil, t.confidence = time.Now().Unix()+challengeWindow, confidence
		t.status = "PROPOSED"
		submittedCount--
		proposedCount++
		wallet(caller).evaluated++
		chain.Emit("ProposeVerdict", "id", id, "reasoning", reasoning, "signer", string(caller))
		return
	}
	if dispute {
		recordDisputeOutcome(t, approved)
		t.method = "human"
		wallet(caller).reviewed++
	} else if human {
		heldCount--
		t.method = "human"
		wallet(caller).reviewed++
	} else {
		submittedCount--
		t.method = "ai"
		wallet(caller).evaluated++
	}
	settle(cur, t, caller, reasoning, approved, confidence)
}

func recordDisputeOutcome(t *task, approved bool) {
	disputedCount--
	wallet(t.proposedSigner).evaluationsReviewed++
	if approved != t.proposedApproved {
		wallet(t.proposedSigner).overturned++
		wallet(t.challenger).disputesWon++
	}
}

func OpenDispute(cur realm, id, proposal, reason string) {
	runtime.AssertOriginCall()
	caller := actor(cur)
	t := lookup(id)
	if !canChallenge(t, caller, proposal, time.Now().Unix()) || !validHex(reason, 64) {
		panic("cannot challenge verdict")
	}
	t.status, t.disputeHash, t.challenger = "DISPUTED", reason, caller
	if t.panel != nil {
		t.panel.commitUntil = time.Now().Unix() + panelCommitTime
	}
	proposedCount--
	disputedCount++
	wallet(caller).disputed++
	chain.Emit("OpenDispute", "id", id, "reason", reason, "signer", string(caller))
}

func canReviewPanel(t *task, member address, now int64) bool {
	return t.status == "DISPUTED" && now < t.deadline+grace &&
		inPanel(t.panel, member) && eligiblePanelMember(t, member)
}

func eligiblePanelMember(t *task, member address) bool {
	return member != feeRecipient && independentReviewer(member, t)
}

func panelVoteDigest(t *task, reviewer address, approved bool, evidence, nonce string) string {
	bound := strings.Join([]string{"rubric-panel-v1", packagePath, t.id, t.proposedHash, t.disputeHash,
		string(reviewer), strconv.FormatBool(approved), evidence, nonce}, "|")
	digest := sha256.Sum256([]byte(bound))
	return hex.EncodeToString(digest[:])
}

func CommitPanelVote(cur realm, id, commitment string) {
	runtime.AssertOriginCall()
	caller := actor(cur)
	t := lookup(id)
	now := time.Now().Unix()
	if !canReviewPanel(t, caller, now) || now >= t.panel.commitUntil ||
		t.panel.votes[caller] != nil || !validHex(commitment, 64) {
		panic("invalid panel vote commitment")
	}
	t.panel.votes[caller] = &reviewVote{commit: commitment}
	chain.Emit("CommitPanelVote", "id", id, "signer", string(caller), "commitment", commitment)
}

func RevealPanelVote(cur realm, id string, approve bool, evidence, nonce string) {
	runtime.AssertOriginCall()
	caller := actor(cur)
	t := lookup(id)
	now := time.Now().Unix()
	if !canReviewPanel(t, caller, now) || now < t.panel.commitUntil ||
		!validHex(evidence, 64) || !validHex(nonce, 32) {
		panic("invalid panel reveal phase")
	}
	vote := t.panel.votes[caller]
	if vote == nil || vote.evidence != "" || vote.commit != panelVoteDigest(t, caller, approve, evidence, nonce) {
		panic("vote does not match the commitment")
	}
	vote.approved, vote.evidence = approve, evidence
	wallet(caller).reviewed++
	chain.Emit("RevealPanelVote", "id", id, "signer", string(caller), "evidence", evidence)
	support := 0
	for _, member := range t.panel.members {
		other := t.panel.votes[member]
		if other != nil && other.evidence != "" && other.approved == approve && eligiblePanelMember(t, member) {
			support++
		}
	}
	if support >= t.panel.quorum {
		t.panel.decision = panelDecision(t, approve)
		digest := sha256.Sum256([]byte(t.panel.decision))
		recordDisputeOutcome(t, approve)
		t.method = "panel"
		settle(cur, t, caller, hex.EncodeToString(digest[:]), approve, 100)
	}
}

func panelDecision(t *task, approved bool) string {
	var votes []string
	for _, member := range t.panel.members {
		vote := t.panel.votes[member]
		if vote != nil && vote.evidence != "" && eligiblePanelMember(t, member) {
			votes = append(votes, "{\"approved\":"+strconv.FormatBool(vote.approved)+
				",\"evidence\":"+quote(vote.evidence)+",\"reviewer\":"+quote(string(member))+"}")
		}
	}
	// Field order matches stableStringify in the public proof verifier.
	return "{\"approved\":" + strconv.FormatBool(approved) + ",\"dispute\":" + quote(t.disputeHash) +
		",\"policy\":\"rubric-panel-v1\",\"proposal\":" + quote(t.proposedHash) + ",\"quorum\":" + strconv.Itoa(t.panel.quorum) +
		",\"votes\":[" + strings.Join(votes, ",") + "]}"
}

func QueryDisputeStatus(id string) string {
	t := tasks[id]
	if t == nil || t.panel == nil {
		return "null"
	}
	var members []string
	for _, member := range t.panel.members {
		vote := t.panel.votes[member]
		members = append(members, "{\"wallet\":"+quote(string(member))+
			",\"committed\":"+strconv.FormatBool(vote != nil)+
			",\"revealed\":"+strconv.FormatBool(vote != nil && vote.evidence != "")+"}")
	}
	return "{\"status\":" + quote(t.status) + ",\"quorum\":" + strconv.Itoa(t.panel.quorum) +
		",\"commitUntil\":" + number(t.panel.commitUntil) + ",\"revealUntil\":" + number(t.deadline+grace) +
		",\"members\":[" + strings.Join(members, ",") + "]}"
}

func canChallenge(t *task, caller address, proposal string, now int64) bool {
	return t.status == "PROPOSED" && now < t.challengeUntil && t.proposedHash == proposal &&
		(t.proposedApproved && caller == t.poster || !t.proposedApproved && caller == t.worker)
}

func canFinalize(t *task, proposal string, now int64) bool {
	return t.status == "PROPOSED" && t.proposedHash == proposal && now >= t.challengeUntil
}

func FinalizeVerdict(cur realm, id, proposal string) {
	runtime.AssertOriginCall()
	actor(cur)
	t := lookup(id)
	if !canFinalize(t, proposal, time.Now().Unix()) {
		panic("verdict is not ready to finalize")
	}
	proposedCount--
	t.method = "ai"
	settle(cur, t, t.proposedSigner, t.proposedHash, t.proposedApproved, t.confidence)
}

func settle(cur realm, t *task, caller address, reasoning string, approved bool, confidence int64) {
	t.reasoning, t.rulingSigner, t.confidence, t.decidedAt = reasoning, caller, confidence, time.Now().Unix()
	t.status = "REFUNDED"
	locked -= t.bounty
	if approved {
		t.status = "SETTLED"
		fee := protocolFee(t.bounty)
		payout := t.bounty - fee
		poster := wallet(t.poster)
		if paid > maxInt64-payout || fees > maxInt64-fee || poster.spent > maxInt64-t.bounty {
			panic("payout accounting limit")
		}
		paid += payout
		fees += fee
		settledCount++
		poster.spent += t.bounty
		poster.fundedAndSettled++
		wallet(t.worker).approved++
		wallet(t.worker).earned += payout
		send(cur, t.worker, payout)
		send(cur, feeRecipient, fee)
	} else {
		wallet(t.worker).rejected++
		refund(cur, t)
	}
	chain.Emit("RecordVerdict", "id", t.id, "reasoning", reasoning, "outcome", t.status)
}

func CancelBounty(cur realm, id string) {
	runtime.AssertOriginCall()
	t := lookup(id)
	if !canCancel(t, actor(cur), time.Now().Unix()) {
		panic("only the poster may cancel an open bounty before its deadline")
	}
	openCount--
	locked -= t.bounty
	t.status, t.method, t.decidedAt = "REFUNDED", "cancel", time.Now().Unix()
	refund(cur, t)
	chain.Emit("CancelBounty", "id", id)
}

func canCancel(t *task, caller address, now int64) bool {
	return caller == t.poster && t.status == "OPEN" && now < t.deadline
}

func Reclaim(cur realm, id string) {
	runtime.AssertOriginCall()
	caller := actor(cur)
	t := lookup(id)
	if caller != t.poster {
		panic("only the poster may reclaim")
	}
	unlock := t.deadline
	switch t.status {
	case "OPEN":
		openCount--
	case "SUBMITTED":
		unlock += grace
		submittedCount--
	case "HELD":
		unlock += grace
		heldCount--
	case "DISPUTED":
		unlock += grace
		disputedCount--
	default:
		panic("already closed")
	}
	if time.Now().Unix() < unlock {
		panic("refund window has not opened")
	}
	t.status, t.method, t.decidedAt = "REFUNDED", "expiry", time.Now().Unix()
	locked -= t.bounty
	refund(cur, t)
	chain.Emit("Reclaim", "id", id)
}

func refund(cur realm, t *task) {
	if refunded > maxInt64-t.bounty {
		panic("refund accounting limit")
	}
	refunded += t.bounty
	refundedCount++
	wallet(t.poster).refunds++
	send(cur, t.poster, t.bounty)
}

func wallet(id address) *walletStats {
	w := wallets[id]
	if w == nil {
		w = &walletStats{}
		wallets[id] = w
	}
	return w
}

func actor(cur realm) address {
	if len(unsafe.OriginSend()) != 0 {
		panic("unexpected coins")
	}
	return cur.Previous().Address()
}

func onlyAdmin(cur realm) {
	if actor(cur) != admin {
		panic("admin authorization required")
	}
}

func protocolFee(amount int64) int64 {
	return amount * feeBPS / 10000
}

func independentHolder(caller address, t *task) bool {
	return (caller == verifier || reviewers[caller]) && caller != t.poster && caller != t.worker
}

func independentReviewer(caller address, t *task) bool {
	return reviewers[caller] && caller != t.poster && caller != t.worker &&
		(!t.challenge || caller != verifier && caller != t.proposedSigner && caller != t.autoHolder)
}

func requireAccount(account, realmAccount address) {
	if !account.IsValid() || account == realmAccount {
		panic("valid external account required")
	}
}

func send(cur realm, recipient address, amount int64) {
	if amount > 0 {
		b := banker.NewBanker(banker.BankerTypeRealmSend, cur)
		b.SendCoins(cur.Address(), recipient, chain.Coins{{Denom: "ugnot", Amount: amount}})
	}
}

func lookup(id string) *task {
	if t := tasks[id]; t != nil {
		return t
	}
	panic("unknown task")
}

func validHex(s string, length int) bool {
	if len(s) != length || s == strings.Repeat("0", length) {
		return false
	}
	for _, ch := range s {
		if (ch < '0' || ch > '9') && (ch < 'a' || ch > 'f') {
			return false
		}
	}
	return true
}

func quote(s string) string {
	return "\"" + s + "\""
}

func number(n int64) string {
	return strconv.FormatInt(n, 10)
}

// The string fields contain only hex, bech32, or fixed enum values.
func taskJSON(t *task) string {
	panel := 0
	if t.panel != nil {
		panel = len(t.panel.members)
	}
	return `{"id":` + quote(t.id) + `,"poster":` + quote(string(t.poster)) +
		`,"worker":` + quote(string(t.worker)) + `,"rubricHash":` + quote(t.rubric) +
		`,"submissionHash":` + quote(t.submission) + `,"holdHash":` + quote(t.hold) +
		`,"verdictHash":` + quote(t.reasoning) + `,"signer":` + quote(string(t.rulingSigner)) +
		`,"amount":` + number(t.bounty) + `,"deadline":` + number(t.deadline) +
		`,"decidedAt":` + number(t.decidedAt) + `,"confidence":` + number(t.confidence) +
		`,"status":` + quote(t.status) + `,"method":` + quote(t.method) +
		`,"challenge":` + strconv.FormatBool(t.challenge) + `,"challengeUntil":` + number(t.challengeUntil) +
		`,"proposedHash":` + quote(t.proposedHash) + `,"proposedSigner":` + quote(string(t.proposedSigner)) +
		`,"proposedApproved":` + strconv.FormatBool(t.proposedApproved) + `,"disputeHash":` + quote(t.disputeHash) +
		`,"challenger":` + quote(string(t.challenger)) + `,"panelSize":` + strconv.Itoa(panel) + "}"
}

// QueryBounty returns a committed, read-only record or the JSON literal null.
func QueryBounty(id string) string {
	t := tasks[id]
	if t == nil {
		return "null"
	}
	return taskJSON(t)
}

func GetBountyStatus(id string) string {
	t := tasks[id]
	if t == nil {
		return ""
	}
	return t.status
}

// VerifySettlement checks a paid bounty against its exact authorized verdict.
func VerifySettlement(id, verdict string) bool {
	t := tasks[id]
	return t != nil && t.status == "SETTLED" && validHex(verdict, 64) && t.reasoning == verdict
}

func ReadProofCommitment(id, field string) string {
	t := tasks[id]
	if t == nil {
		return ""
	}
	switch field {
	case "rubric":
		return t.rubric
	case "submission":
		return t.submission
	case "verdict":
		return t.reasoning
	case "proposal":
		return t.proposedHash
	case "dispute":
		return t.disputeHash
	case "hold":
		return t.hold
	}
	return ""
}

func GetProtocolStats() string {
	return Render("stats")
}

func GetWalletReputation(account address) string {
	w := wallets[account]
	if w == nil {
		return "null"
	}
	return "{\"funded\":" + number(w.posted) +
		",\"submitted\":" + number(w.worked) +
		",\"approved\":" + number(w.approved) +
		",\"rejected\":" + number(w.rejected) +
		",\"earned\":" + number(w.earned) +
		",\"reviewed\":" + number(w.reviewed) + "}"
}

func QueryMilestones(id string) string {
	p := projects[id]
	if p == nil {
		return "null"
	}
	items := make([]string, 0, len(p.ids))
	for _, milestone := range p.ids {
		items = append(items, QueryBounty(milestone))
	}
	return "{\"total\":" + number(p.total) + ",\"sequential\":" +
		strconv.FormatBool(p.sequential) + ",\"milestones\":[" + strings.Join(items, ",") + "]}"
}

func Render(path string) string {
	if path == "config" {
		return `{"admin":` + quote(string(admin)) + `,"verifier":` + quote(string(verifier)) +
			`,"feeRecipient":` + quote(string(feeRecipient)) + `,"maxBounty":` + number(capAmount) +
			`,"paused":` + strconv.FormatBool(paused) + `,"feeBps":` + number(feeBPS) +
			`,"grace":` + number(grace) + `,"challengeWindow":` + number(challengeWindow) + "}"
	}
	if path == "stats" {
		return `{"open":` + number(openCount) + `,"submitted":` + number(submittedCount) + `,"held":` + number(heldCount) +
			`,"settled":` + number(settledCount) + `,"refunded":` + number(refundedCount) +
			`,"locked":` + number(locked) + `,"paid":` + number(paid) +
			`,"proposed":` + number(proposedCount) + `,"disputed":` + number(disputedCount) +
			`,"returned":` + number(refunded) + `,"fees":` + number(fees) + "}"
	}
	if strings.HasPrefix(path, "reviewer/") {
		return strconv.FormatBool(reviewers[address(strings.TrimPrefix(path, "reviewer/"))])
	}
	if strings.HasPrefix(path, "task/") {
		return QueryBounty(strings.TrimPrefix(path, "task/"))
	}
	if strings.HasPrefix(path, "milestones/") {
		return QueryMilestones(strings.TrimPrefix(path, "milestones/"))
	}
	if strings.HasPrefix(path, "panel/") {
		return QueryDisputeStatus(strings.TrimPrefix(path, "panel/"))
	}
	if strings.HasPrefix(path, "panelverdict/") {
		t := tasks[strings.TrimPrefix(path, "panelverdict/")]
		if t == nil || t.panel == nil || t.panel.decision == "" {
			return "null"
		}
		return t.panel.decision
	}
	if strings.HasPrefix(path, "list/") {
		offset, err := strconv.Atoi(strings.TrimPrefix(path, "list/"))
		if err != nil || offset < 0 || offset >= len(order) {
			return "[]"
		}
		items := make([]string, 0, pageSize)
		for i := len(order) - 1 - offset; i >= 0 && len(items) < pageSize; i-- {
			items = append(items, taskJSON(tasks[order[i]]))
		}
		return "[" + strings.Join(items, ",") + "]"
	}
	return renderPage(path)
}

func renderPage(path string) string {
	root := "/" + strings.TrimPrefix(packagePath, "gno.land/")
	nav := "[Overview](" + root + ") · [Bounties](" + root + ":bounties) · [Actions](" + root + "$help)\n\n"
	if strings.HasPrefix(path, "stewards/") {
		id := strings.TrimPrefix(path, "stewards/")
		t := tasks[id]
		if t == nil || t.panel == nil {
			return nav + "# Review panel unavailable"
		}
		out := nav + "# Stewards Room\n\n[Bounty " + id + "](" + root + ":bounty/" + id + ") · " + t.status +
			"\n\nThe creator selected this permissioned panel from the realm's authorized reviewers. Required matching votes: " +
			strconv.Itoa(t.panel.quorum) + ".\n\n"
		if t.panel.commitUntil > 0 {
			out += "Commit cutoff: " + time.Unix(t.panel.commitUntil, 0).UTC().Format(time.RFC3339) +
				". Reveal cutoff: " + time.Unix(t.deadline+grace, 0).UTC().Format(time.RFC3339) + ".\n\n"
		}
		for _, member := range t.panel.members {
			status := "Awaiting commitment"
			vote := t.panel.votes[member]
			if vote != nil {
				status = "Committed"
				if vote.evidence != "" {
					status = "Revealed"
				}
			}
			out += "- " + string(member) + " · " + status + "\n"
		}
		if t.panel.decision != "" {
			out += "\n[Committed decision transcript](" + root + ":panelverdict/" + id + ")"
		}
		return out
	}
	if strings.HasPrefix(path, "project/") {
		id := strings.TrimPrefix(path, "project/")
		p := projects[id]
		if p == nil {
			return nav + "# Project unavailable"
		}
		var escrow, rewarded, returned, projectFees int64
		var rows []string
		for position, milestone := range p.ids {
			t := tasks[milestone]
			if t.status == "SETTLED" {
				fee := protocolFee(t.bounty)
				rewarded += t.bounty - fee
				projectFees += fee
			} else if t.status == "REFUNDED" {
				returned += t.bounty
			} else {
				escrow += t.bounty
			}
			label := t.status
			if label == "OPEN" && !milestoneOpen(t) {
				label = "Awaiting previous payout"
			}
			rows = append(rows, "- "+strconv.Itoa(position+1)+". ["+milestone+"]("+root+":bounty/"+milestone+") · "+label+" · "+number(t.bounty)+" ugnot")
		}
		return nav + "# Project milestones\n\n" + number(p.total) + " ugnot funded · " + number(escrow) +
			" locked · " + number(rewarded) + " paid · " + number(projectFees) + " fees · " + number(returned) +
			" refunded\n\n" + strings.Join(rows, "\n")
	}
	if strings.HasPrefix(path, "bounty/") {
		t := tasks[strings.TrimPrefix(path, "bounty/")]
		if t == nil {
			return nav + "# Bounty unavailable"
		}
		out := nav + "# Bounty `" + t.id + "`\n\n" +
			"| State | " + t.status + " |\n| --- | --- |\n" +
			"| Bounty | " + number(t.bounty) + " ugnot |\n" +
			"| Poster | [" + string(t.poster) + "](" + root + ":wallet/" + string(t.poster) + ") |\n" +
			"| Work deadline (UTC) | " + time.Unix(t.deadline, 0).UTC().Format(time.RFC3339) + " |\n"
		if t.worker != "" {
			out += "| Worker | [" + string(t.worker) + "](" + root + ":wallet/" + string(t.worker) + ") |\n"
		}
		if t.project != "" {
			out += "| Project | [" + t.project + "](" + root + ":project/" + t.project + ") |\n"
		}
		if t.panel != nil {
			out += "| Review panel | [" + strconv.Itoa(t.panel.quorum) + " votes required](" + root + ":stewards/" + t.id + ") |\n"
		}
		out += "| Criteria commitment | `" + t.rubric + "` |\n"
		if t.submission != "" {
			out += "| Submission commitment | `" + t.submission + "` |\n"
		}
		if t.hold != "" {
			out += "| Hold commitment | `" + t.hold + "` |\n"
		}
		if t.proposedHash != "" {
			out += "| Proposed verdict | `" + t.proposedHash + "` by " + string(t.proposedSigner) + " |\n" +
				"| Challenge cutoff (UTC) | " + time.Unix(t.challengeUntil, 0).UTC().Format(time.RFC3339) + " |\n"
		}
		if t.disputeHash != "" {
			out += "| Dispute commitment | `" + t.disputeHash + "` by " + string(t.challenger) + " |\n"
		}
		if t.reasoning != "" {
			out += "| Final verdict | `" + t.reasoning + "` by " + string(t.rulingSigner) + " |\n"
		}
		if t.method != "" {
			out += "| Settlement route | " + t.method + " |\n"
		}
		if t.status == "SETTLED" {
			out += "| Worker payout | " + number(t.bounty-protocolFee(t.bounty)) + " ugnot |\n"
		} else if t.status == "REFUNDED" {
			out += "| Poster refund | " + number(t.bounty) + " ugnot |\n"
		}
		return out
	}
	if strings.HasPrefix(path, "wallet/") {
		id := address(strings.TrimPrefix(path, "wallet/"))
		if !id.IsValid() {
			return nav + "# Invalid wallet"
		}
		w := wallets[id]
		if w == nil {
			return nav + "# Wallet activity\n\nThis wallet has no activity in this realm."
		}
		return nav + "# Wallet activity\n\n`" + string(id) + "`\n\n" +
			"- " + number(w.posted) + " funded · " + number(w.fundedAndSettled) + " paid as poster · " + number(w.worked) + " submitted\n" +
			"- " + number(w.approved) + " approved · " + number(w.rejected) + " rejected · " + number(w.refunds) + " refunds\n" +
			"- " + number(w.earned) + " ugnot earned · " + number(w.spent) + " ugnot settled as poster\n" +
			"- " + number(w.disputed) + " challenges filed · " + number(w.disputesWon) + " challenges won\n" +
			"- " + number(w.evaluated) + " AI decisions recorded · " + number(w.evaluationsReviewed) + " reviewed · " +
			number(w.overturned) + " overturned · " + number(w.reviewed) + " independent decisions made\n\n" +
			"These are raw realm activity totals. Examine the linked wallet and bounty history when assessing reputation."
	}
	title := "# Rubric · Proof Circuit\n\nGNOT escrow for work with sealed acceptance criteria.\n\n"
	if path == "bounties" || strings.HasPrefix(path, "bounties/") {
		offset := 0
		if path != "bounties" {
			parsed, err := strconv.Atoi(strings.TrimPrefix(path, "bounties/"))
			if err != nil || parsed < 0 || parsed >= len(order) {
				return nav + "# No further bounties"
			}
			offset = parsed
		}
		return nav + "# Bounties\n\n" + nativeBounties(root, offset)
	}
	if path != "" {
		return nav + "# View unavailable"
	}
	return nav + title +
		"- " + number(openCount) + " funded and open · " + number(submittedCount) + " awaiting verification · " + number(heldCount) + " on hold\n" +
		"- " + number(proposedCount) + " proposed verdicts · " + number(disputedCount) + " disputed\n" +
		"- " + number(settledCount) + " paid · " + number(refundedCount) + " refunded\n" +
		"- " + number(locked) + " ugnot locked · " + number(paid) + " ugnot paid to workers · " + number(refunded) + " ugnot returned · " + number(fees) + " ugnot in fees\n\n" +
		"## Recent bounties\n\n" + nativeBounties(root, 0)
}

func nativeBounties(root string, offset int) string {
	if len(order) == 0 {
		return "No bounties have been funded."
	}
	var items []string
	for i := len(order) - 1 - offset; i >= 0 && len(items) < pageSize; i-- {
		t := tasks[order[i]]
		items = append(items, "- ["+t.id+"]("+root+":bounty/"+t.id+") · "+t.status+" · "+number(t.bounty)+" ugnot")
	}
	out := strings.Join(items, "\n")
	if offset+pageSize < len(order) {
		out += "\n\n[Older bounties](" + root + ":bounties/" + strconv.Itoa(offset+pageSize) + ")"
	}
	return out
}
