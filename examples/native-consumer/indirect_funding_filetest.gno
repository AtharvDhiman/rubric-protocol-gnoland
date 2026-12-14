// PKGPATH: gno.land/r/demo/indirect_funding

package indirect_funding

import (
	"chain"
	"strings"
	"testing"
	"time"

	"gno.land/r/demo/proofcircuit"
)

func main(cur realm) {
	testing.SetOriginCaller(address("g1r95r4puygzu4ktlxml797y85mmf367ysflkwxm"))
	testing.SetOriginSend(chain.Coins{{Denom: "ugnot", Amount: 100}})
	forward(cross(cur))
}

func forward(cur realm) {
	proofcircuit.Seal(cross(cur), strings.Repeat("a", 32), strings.Repeat("b", 64), time.Now().Unix()+60, 100)
}

// Error:
// invalid non-origin call
