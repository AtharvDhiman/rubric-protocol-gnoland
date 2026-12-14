"""List open Rubric bounties and read a proof using only the standard library."""
import argparse
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "sdk" / "python"))
from rubric_client import RubricClient, RubricClientError, verify_chain_state


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="https://rubric-protocol-gnoland.vercel.app")
    parser.add_argument("--bounty")
    parser.add_argument("--v24", action="store_true", help="Use the Onyx V24 circuit and proof API")
    parser.add_argument("--rpc", help="Trusted Gno RPC origin for a read-only comparison")
    parser.add_argument("--realm", help="Independently confirmed realm path")
    args = parser.parse_args()
    if (args.rpc or args.realm) and not (args.bounty and args.rpc and args.realm):
        parser.error("Supply --bounty, --rpc and --realm together to check a proof.")
    try:
        client = RubricClient(args.base, timeout=15, version="V24" if args.v24 else "V1")
        if not args.bounty:
            result = client.bounties()
            if not result["ready"]:
                parser.error("The realm is " + result.get("realmStatus", "unavailable"))
            print(json.dumps(result["tasks"], indent=2))
            return 0
        proof = client.proof(args.bounty)
        if not args.rpc:
            print(json.dumps(proof, indent=2))
            return 0
        checks = verify_chain_state(proof, args.rpc, trusted_realm=args.realm)
        print(json.dumps(checks, indent=2))
        return 0 if checks["state_matches"] and checks["evidence_matches"] else 1
    except (RubricClientError, ValueError, KeyError, TypeError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    raise SystemExit(main())
