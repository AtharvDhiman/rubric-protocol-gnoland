// PKGPATH: gno.land/r/demo/not_admin

package not_admin

import (
	"testing"

	"gno.land/r/demo/proofcircuit"
)

func main(cur realm) {
	caller := address("g1r95r4puygzu4ktlxml797y85mmf367ysflkwxm")
	testing.SetOriginCaller(caller)
	proofcircuit.SetOperators(cross(cur), caller, caller)
}

// Error:
// admin authorization required
