package circuitconsumer

import "gno.land/r/demo/proofcircuit"

// Read a settlement before granting a downstream entitlement. Application-specific
// write authorization belongs in the consuming realm.
func AcceptContribution(id, verdict string) bool {
	return proofcircuit.VerifySettlement(id, verdict)
}

func Render(path string) string {
	if path == "stats" {
		return proofcircuit.GetProtocolStats()
	}
	return proofcircuit.QueryBounty(path)
}
