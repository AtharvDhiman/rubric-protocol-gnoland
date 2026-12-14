"""Read-only Rubric client with offline digests and direct Gno RPC checks."""

import base64
import hashlib
import json
import re
import unicodedata
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, build_opener


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise HTTPError(req.full_url, code, "Redirect refused", headers, fp)


class RubricClientError(RuntimeError):
    def __init__(self, message, status=None):
        super().__init__(message)
        self.status = status


class RubricClient:
    def __init__(self, origin, timeout=12, max_retries=2):
        parts = urlsplit(origin)
        loopback = parts.hostname in ("127.0.0.1", "localhost", "::1")
        if (not parts.hostname or parts.username or parts.password or parts.query or parts.fragment
                or parts.path not in ("", "/")
                or not (parts.scheme == "https" or (parts.scheme == "http" and loopback))):
            raise ValueError("Use an HTTPS application origin or a loopback development origin.")
        self.origin = origin.rstrip("/")
        self.timeout = timeout
        self.max_retries = max(0, min(3, int(max_retries)))
        self._opener = build_opener(_NoRedirect())

    def _read(self, path, params):
        query = ("?" + urlencode(params)) if params else ""
        url = self.origin + path + query
        last_error = None
        for attempt in range(self.max_retries + 1):
            try:
                with self._opener.open(url, timeout=self.timeout) as response:
                    payload = response.read(300001)
                if len(payload) > 300000:
                    raise ValueError("Response is larger than the proof limit.")
                return json.loads(payload)
            except HTTPError as exc:
                last_error = exc
                if exc.code in (429, 502, 503, 504) and attempt < self.max_retries:
                    continue
                raise RubricClientError(f"HTTP {exc.code}: {exc.reason}", status=exc.code) from exc
        raise RubricClientError("Rubric read request failed.") from last_error

    def bounties(self, status="OPEN", category=None, q=None, sort=None):
        params = {}
        if status:
            params["status"] = status
        if category:
            params["category"] = category
        if q:
            params["q"] = q
        if sort:
            params["sort"] = sort
        return self._read("/api/circuit", params)

    def bounty(self, bounty_id):
        return self._read("/api/circuit", {"id": _bounty_id(bounty_id)})["task"]

    def proof(self, bounty_id):
        return self._read("/api/proof", {"id": _bounty_id(bounty_id)})["proof"]

    def chain_reference(self, bounty_id):
        return self._read("/api/proof", {"id": _bounty_id(bounty_id), "verify": "1"})["reference"]

    def passport(self, wallet):
        if not re.fullmatch(r"g1[023456789acdefghjklmnpqrstuvwxyz]{38}", wallet):
            raise ValueError("Invalid Gno wallet address.")
        return self._read("/api/v2/passport", {"wallet": wallet})["passport"]

    def workflow(self, bounty_id):
        return self._read("/api/v2/workflows", {"id": _bounty_id(bounty_id)}).get("workflow")

    def milestones(self, project_id):
        return self._read("/api/v2/workflows", {"project": _bounty_id(project_id)}).get("project")

    def podium(self, category=None):
        if category is not None and category not in ("Labeling", "Code", "Content", "Verification"):
            raise ValueError("Invalid category.")
        return self._read("/api/v2/podium", {"category": category} if category else {})

    def stats(self):
        return self._read("/api/circuit", {"view": "stats"})["stats"]

    def quorum(self, bounty_id):
        return self._read("/api/v2/quorum", {"id": _bounty_id(bounty_id)})

    def verifier_jobs(self, wallet):
        if not re.fullmatch(r"g1[023456789acdefghjklmnpqrstuvwxyz]{38}", wallet):
            raise ValueError("Invalid Gno wallet address.")
        return self._read("/api/v2/quorum", {"wallet": wallet, "jobs": "1"})

    def verifier_overview(self, wallet=None):
        params = {}
        if wallet is not None:
            if not re.fullmatch(r"g1[023456789acdefghjklmnpqrstuvwxyz]{38}", wallet):
                raise ValueError("Invalid Gno wallet address.")
            params["wallet"] = wallet
        return self._read("/api/v2/verifiers", params)

    def agent_jobs(self, wallet=None):
        params = {}
        if wallet is not None:
            if not re.fullmatch(r"g1[023456789acdefghjklmnpqrstuvwxyz]{38}", wallet):
                raise ValueError("Invalid Gno wallet address.")
            params["wallet"] = wallet
        return self._read("/api/v2/agents/jobs", params)

    def risk_analysis(self, wallet=None):
        params = {}
        if wallet is not None:
            if not re.fullmatch(r"g1[023456789acdefghjklmnpqrstuvwxyz]{38}", wallet):
                raise ValueError("Invalid Gno wallet address.")
            params["wallet"] = wallet
        return self._read("/api/v2/risk", params)

    def evidence_availability(self, task_id):
        if not task_id or len(task_id) > 64:
            raise ValueError("Invalid task ID.")
        return self._read("/api/v2/evidence/manifests", {"task": task_id})

    def provider_health(self):
        return self._read("/api/v2/ai/providers", {})

    def telemetry(self, days=7, category=None):
        params = {"days": str(days)}
        if category:
            params["category"] = category
        return self._read("/api/v2/metrics", params)


def _bounty_id(value):
    if not re.fullmatch(r"[a-f0-9]{32}", value):
        raise ValueError("Invalid bounty ID.")
    return value


_JS_SPACES = re.compile(r"[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+")


def _rubric_text(value):
    return _JS_SPACES.sub(" ", unicodedata.normalize("NFC", value)).strip(" ")


def _sha256(value, *, sorted_keys=False):
    canonical = json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=sorted_keys, allow_nan=False)
    return hashlib.sha256(canonical.encode()).hexdigest()


def rubric_hash(rubric):
    """Return the legacy V1 or category-bound V2 criteria commitment."""
    canonical = {"v": 2, "category": rubric["category"]} if "category" in rubric else {"v": 1}
    canonical["title"] = _rubric_text(rubric["title"])
    canonical["clauses"] = list(filter(None, map(_rubric_text, rubric["clauses"])))
    return _sha256(canonical)


def submission_hash(submission):
    """Return the digest for normalized UTF-8 work evidence."""
    content = unicodedata.normalize("NFC", submission).replace("\r\n", "\n").replace("\r", "\n")
    edges = re.compile(r"^(?:" + _JS_SPACES.pattern + r")|(?:" + _JS_SPACES.pattern + r")$")
    return _sha256({"v": 1, "submission": edges.sub("", content)})


def verify_evidence(bundle):
    """Check criteria and work locally. Use a fresh trusted chain reference for settlement."""
    if bundle.get("version") != 1:
        raise ValueError("Unsupported bundle format.")
    task, evidence = bundle["task"], bundle["evidence"]
    rubric = evidence.get("rubric")
    submission = evidence.get("submission")
    result = {"rubric": None, "submission": None}
    if rubric is not None:
        result["rubric"] = rubric_hash(rubric) == task["rubricHash"]
    if submission is not None:
        result["submission"] = submission_hash(submission) == task["submissionHash"]
    return result


def verify_quorum(bundle):
    """Check a V1 quorum transcript and supplied reports against bundle commitments."""
    task = bundle["task"]
    threshold = task.get("quorumThreshold")
    quorum = bundle.get("quorum")
    reports = bundle.get("quorumAssessments", [])
    if threshold is None:
        return quorum is None and not reports
    if not isinstance(quorum, dict) or threshold not in (2, 3) or quorum.get("threshold") != threshold:
        return False
    members, votes = quorum.get("members", []), quorum.get("votes", [])
    actors = [vote["verifier"] for vote in votes]
    if len(members) != 3 or len(set(members)) != 3 or len(set(actors)) != len(actors) or set(actors) - set(members):
        return False
    network = bundle["network"]
    binding = {"policy": "rubric-quorum-v1", "chainId": network["chainId"], "realm": network["realm"],
               "bounty": task["id"], "rubric": task["rubricHash"], "submission": task["submissionHash"]}
    for report in reports:
        if any(report.get(key) != value for key, value in binding.items()) or not any(
            vote["evidence"] == _sha256(report, sorted_keys=True) and
            all(vote[key] == report.get(key) for key in ("verifier", "approved", "confidence"))
            for vote in votes
        ):
            return False
    proposal = bundle["evidence"].get("proposal")
    if not task.get("proposedHash"):
        return proposal is None
    approved = task.get("proposedApproved")
    transcript = {"id": task["id"], "policy": binding["policy"], "realm": binding["realm"], "rubric": binding["rubric"],
                  "submission": binding["submission"], "approved": approved, "threshold": threshold, "votes": votes}
    return (proposal == transcript and sum(vote["approved"] is approved for vote in votes) >= threshold
            and _sha256(transcript, sorted_keys=True) == task["proposedHash"])


def verify_chain_state(bundle, trusted_rpc):
    """Compare a bundle with a trusted RPC selected by the caller.

    This checks realm state and commitments. Use the application receipt reference
    or check the transactions separately to establish transaction provenance.
    """
    if bundle.get("version") != 1:
        raise ValueError("Unsupported bundle format.")
    rpc = RubricClient(trusted_rpc)
    network, task = bundle["network"], bundle["task"]
    realm = network["realm"]
    if not re.fullmatch(r"gno\.land/r/[a-z0-9][a-z0-9_]*(?:/[a-z][a-z0-9_]*)+", realm):
        raise ValueError("Invalid Gno realm.")
    status = rpc._read("/status", {})["result"]
    sync = status["sync_info"]
    if status["node_info"]["network"] != network["chainId"] or sync["catching_up"] is not False:
        raise ValueError("RPC does not match the proof network or is still synchronizing.")
    height = int(sync["latest_block_height"])
    if height < 1:
        raise ValueError("RPC did not return a confirmed block.")

    def render(key):
        source = (realm + ":" + key).encode().hex()
        data = rpc._read("/abci_query", {"path": '"vm/qrender"', "data": "0x" + source})["result"]["response"]
        envelope = data.get("ResponseBase", data)
        if envelope.get("Error") or envelope.get("error") or int(envelope.get("code", 0)):
            raise ValueError("Realm query failed.")
        return json.loads(base64.b64decode(envelope.get("Data") or envelope["data"], validate=True))

    bounty = _bounty_id(task["id"])
    current = render("task/" + bounty)
    # RPC may include new fields omitted by older proof exports. Compare every
    # field in the archive and explicitly require the financial commitments.
    required = {"id", "amount", "poster", "worker", "rubricHash", "submissionHash", "verdictHash", "status", "method"}
    matches = bool(current is not None and required.issubset(task)
                   and all(current.get(key) == value for key, value in task.items()))
    if matches and task.get("quorumThreshold"):
        expected = bundle.get("quorum") or {}
        observed = render("quorum/" + bounty) or {}
        matches = all(expected.get(key) == observed.get(key)
                      for key in ("members", "threshold", "votes", "voteUntil", "challengeSeconds"))
    checks = verify_evidence(bundle)
    evidence_matches = all(value is not False for value in checks.values()) and all(
        not task[key] or checks[entry] is True for key, entry in (("rubricHash", "rubric"), ("submissionHash", "submission"))
    )
    evidence = bundle["evidence"]
    if task.get("verdictHash"):
        evidence_matches = (evidence_matches and isinstance(evidence.get("verdict"), dict)
                            and _sha256(evidence["verdict"], sorted_keys=True) == task["verdictHash"])
    finalized = matches and current["status"] in ("SETTLED", "REFUNDED")
    return {"block": height, "state_matches": matches, "terminal_state": finalized,
            "evidence_matches": evidence_matches and verify_quorum(bundle)}
