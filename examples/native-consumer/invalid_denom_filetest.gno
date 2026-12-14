// PKGPATH: gno.land/r/demo/invalid_denom

package invalid_denom

import (
	"chain"
	"strings"
	"testing"
	"time"

	"gno.land/r/demo/proofcircuit"
)

func main(cur realm) {
	testing.SetRealm(testing.NewUserRealm(address("g1r95r4puygzu4ktlxml797y85mmf367ysflkwxm")))
	testing.SetOriginSend(chain.Coins{{Denom: "other", Amount: 1}, {Denom: "ugnot", Amount: 100}})
	proofcircuit.Seal(cross(cur), strings.Repeat("a", 32), strings.Repeat("b", 64), time.Now().Unix()+60, 100)
}

// Error:
// attach the exact bounty in ugnot
