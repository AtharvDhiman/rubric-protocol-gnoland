"""List open Rubric bounties and read a proof using only the standard library."""
import argparse
import json
from urllib.parse import urlencode
from urllib.request import urlopen

parser = argparse.ArgumentParser()
parser.add_argument("--base", default="https://rubric-protocol-gnoland.vercel.app")
parser.add_argument("--bounty")
args = parser.parse_args()
path = "/api/proof?" + urlencode({"id": args.bounty}) if args.bounty else "/api/circuit?status=OPEN"
with urlopen(args.base.rstrip("/") + path, timeout=15) as response:
    result = json.load(response)
if not args.bounty and not result["ready"]:
    print("The realm is", result.get("realmStatus", "unavailable"))
else:
    print(json.dumps(result.get("proof", result["tasks"] if "tasks" in result else None), indent=2))
