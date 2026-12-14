package proofcircuit

import (
	"chain"
	"chain/banker"
	"chain/runtime"
	"chain/runtime/unsafe"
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

func seal(cur realm, id, rubric string, deadline, bounty int64, challenge bool) {
	now := time.Now().Unix()
	if paused || !validHex(id, 32) || !validHex(rubric, 64) || tasks[id] != nil {
		panic("cannot seal task")
	}
	if deadline <= now || deadline > now+maxWindow {
		panic("deadline must be within the next 30 days")
	}
	sent := unsafe.OriginSend()
	if bounty < 1 || bounty > capAmount || len(sent) != 1 || sent[0].Denom != "ugnot" || sent[0].Amount != bounty {
		panic("attach the exact bounty in ugnot")
	}
	if locked > maxInt64-bounty {
		panic("escrow accounting limit")
	}
	poster := cur.Previous().Address()
	tasks[id] = &task{id: id, rubric: rubric, poster: poster, bounty: bounty, deadline: deadline, status: "OPEN", challenge: challenge}
	wallet(poster).posted++
	order = append(order, id)
	locked += bounty
	openCount++
	chain.Emit("Seal", "id", id, "rubric", rubric)
}

func SubmitWork(cur realm, id, submission string) {
	runtime.AssertOriginCall()
	caller := actor(cur)
	t := lookup(id)
	if t.status != "OPEN" || t.poster == caller || time.Now().Unix() >= t.deadline || !validHex(submission, 64) {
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
	dispute := t.status == "DISPUTED" && independentReviewer(caller, t) && confidence == 100
	if (!ai && !human && !dispute) || t.submission != submission || !validHex(reasoning, 64) ||
		confidence < 0 || confidence > 100 || time.Now().Unix() >= t.deadline+grace {
		panic("cannot record verdict")
	}
	if ai && t.challenge {
		if confidence < 65 || time.Now().Unix()+challengeWindow >= t.deadline+grace {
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
		disputedCount--
		t.method = "human"
		wallet(caller).reviewed++
		wallet(t.proposedSigner).evaluationsReviewed++
		if approved != t.proposedApproved {
			wallet(t.proposedSigner).overturned++
			wallet(t.challenger).disputesWon++
		}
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

func OpenDispute(cur realm, id, proposal, reason string) {
	runtime.AssertOriginCall()
	caller := actor(cur)
	t := lookup(id)
	if !canChallenge(t, caller, proposal, time.Now().Unix()) || !validHex(reason, 64) {
		panic("cannot challenge verdict")
	}
	t.status, t.disputeHash, t.challenger = "DISPUTED", reason, caller
	proposedCount--
	disputedCount++
	wallet(caller).disputed++
	chain.Emit("OpenDispute", "id", id, "reason", reason, "signer", string(caller))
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
		`,"challenger":` + quote(string(t.challenger)) + "}"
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
		t := tasks[strings.TrimPrefix(path, "task/")]
		if t == nil {
			return "null"
		}
		return taskJSON(t)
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
