// PKGPATH: gno.land/r/demo/double_refund

package double_refund

import (
	"chain"
	"strings"
	"testing"
	"time"

	"gno.land/r/demo/proofcircuit"
)

func main(cur realm) {
	id := strings.Repeat("2", 32)
	coins := chain.Coins{{Denom: "ugnot", Amount: 100}}
	testing.IssueCoins(chain.PackageAddress("gno.land/r/demo/proofcircuit"), coins)
	testing.SetOriginCaller(address("g1r95r4puygzu4ktlxml797y85mmf367ysflkwxm"))
	testing.SetOriginSend(coins)
	proofcircuit.Seal(cross(cur), id, strings.Repeat("b", 64), time.Now().Unix()+60, 100)
	testing.SetOriginSend(nil)
	proofcircuit.CancelBounty(cross(cur), id)
	if proofcircuit.GetBountyStatus(id) != "REFUNDED" {
		panic("first cancellation must refund the deposit")
	}
	proofcircuit.CancelBounty(cross(cur), id)
}

// Error:
// only the poster may cancel an open bounty before its deadline
