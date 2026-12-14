// PKGPATH: gno.land/r/demo/forged_attestation

package forged_attestation

import (
	"chain"
	"strings"
	"testing"
	"time"

	"gno.land/r/demo/circuitconsumer"
	"gno.land/r/demo/proofcircuit"
)

func main(cur realm) {
	poster := address("g1r95r4puygzu4ktlxml797y85mmf367ysflkwxm")
	worker := address("g1dpw937a3552us73u9e4mw6ltuw87ejat8hzmx0")
	id, digest := strings.Repeat("1", 32), strings.Repeat("b", 64)
	coins := chain.Coins{{Denom: "ugnot", Amount: 100}}
	testing.IssueCoins(chain.PackageAddress("gno.land/r/demo/proofcircuit"), coins)
	testing.SetOriginCaller(poster)
	testing.SetOriginSend(coins)
	proofcircuit.Seal(cross(cur), id, digest, time.Now().Unix()+60, 100)
	testing.SetOriginCaller(worker)
	testing.SetOriginSend(nil)
	proofcircuit.SubmitWork(cross(cur), id, digest)
	testing.SetOriginCaller(address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5"))
	proofcircuit.RecordVerdict(cross(cur), id, digest, digest, true, 70)
	// The poster has a wallet profile, but did not deliver the work.
	testing.SetOriginCaller(poster)
	circuitconsumer.RecordVerifiedAgentWork(cross(cur), id, digest, poster)
}

// Error:
// only the settled submitter can attest this delivery
