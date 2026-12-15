"""Read-only Rubric client with offline digests and direct Gno RPC checks."""

from __future__ import annotations

import base64
import hashlib
import json
import math
import re
import time
import unicodedata
from http.client import IncompleteRead
from typing import Any, TypedDict
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, build_opener


class ChainChecks(TypedDict):
    block: int
    state_matches: bool
    terminal_state: bool
    evidence_matches: bool


class UnsignedSubmission(TypedDict):
    content: str
    args: list[str]


_CATEGORIES = ("Labeling", "Code", "Content", "Verification")
ONYX_V1_REALM = "gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit"
ONYX_V24_REALM = ONYX_V1_REALM + "/v24"
ONYX_V25_REALM = ONYX_V1_REALM + "/v25"
_ONYX_REALMS = {"V24": ONYX_V24_REALM, "V25": ONYX_V25_REALM}
_LEGACY_COMMIT_SECONDS = 12 * 60 * 60
_TEST_COMMIT_SECONDS = 5 * 60
_VERSIONED_ROUTES = {
    "/api/circuit", "/api/circuit/health", "/api/proof", "/api/v2/workflows",
    "/api/v2/passport", "/api/v2/podium", "/api/v2/quorum", "/api/v2/metrics",
    "/api/v2/agents", "/api/v2/agents/jobs", "/api/v2/verifiers", "/api/v2/risk",
    "/api/v2/ai/providers", "/api/v2/recommendations", "/api/v2/proof-badge", "/api/v2/evidence/manifests",
}


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise HTTPError(req.full_url, code, "Redirect refused", headers, fp)


class RubricClientError(RuntimeError):
    def __init__(self, message, status=None):
        super().__init__(message)
        self.status = status


class RubricClient:
    def __init__(self, origin: str, timeout: float = 12, max_retries: int = 2, *, version: str = "V1"):
        if not isinstance(origin, str) or re.search(r"[\s\x00-\x1f\x7f\\?#]", origin):
            raise ValueError("Invalid origin.")
        parts = urlsplit(origin)
        loopback = parts.hostname in ("127.0.0.1", "localhost", "::1")
        if (not parts.hostname or parts.username is not None or parts.port == 0 or parts.netloc.endswith(":")
                or parts.path not in ("", "/")
                or not (parts.scheme == "https" or (parts.scheme == "http" and loopback))):
            raise ValueError("Use an HTTPS application origin or a loopback development origin.")
        if type(timeout) not in (float, int) or not math.isfinite(timeout) or timeout <= 0:
            raise ValueError("Use a finite positive timeout.")
        if version not in ("V1", *_ONYX_REALMS):
            raise ValueError("Unsupported Rubric version.")
        self.version = version
        self.origin = origin.rstrip("/")
        self.timeout = timeout
        self.max_retries = max(0, min(3, int(max_retries)))
        self._opener = build_opener(_NoRedirect())

    def _read(self, path: str, params: dict[str, str]) -> dict[str, Any]:
        query = ("?" + urlencode(params)) if params else ""
        url = self.origin + path + query
        for attempt in range(self.max_retries + 1):
            try:
                with self._opener.open(url, timeout=self.timeout) as response:
                    payload = response.read(300001)
                if len(payload) > 300000:
                    raise ValueError("Response is larger than the proof limit.")
                parsed = json.loads(payload)
                if not isinstance(parsed, dict):
                    raise ValueError("Expected a JSON response object.")
                return parsed
            except HTTPError as exc:
                exc.close()
                if exc.code not in (429, 502, 503, 504) or attempt == self.max_retries:
                    raise RubricClientError(f"HTTP {exc.code}: {exc.reason}", status=exc.code) from exc
            except (URLError, TimeoutError, ConnectionError, IncompleteRead) as exc:
                if attempt == self.max_retries:
                    raise RubricClientError("Rubric read request failed.") from exc
            time.sleep(0.15 * 2 ** attempt)
        raise RubricClientError("Rubric read request failed.")

    def _check_realm(self, network):
        realm = network.get("realm") if isinstance(network, dict) else None
        if self.version == "V1":
            matches = realm not in _ONYX_REALMS.values()
        else:
            matches = (isinstance(network, dict) and network.get("chainId") == "onyx-1"
                       and realm == _ONYX_REALMS[self.version])
        if not matches:
            raise RubricClientError("Response does not match the selected Rubric deployment.")

    def _route(self, path: str) -> str:
        # Keep RPC reads separate. A versioned request must never fall back to another realm.
        if self.version == "V1":
            return path
        if self.version not in _ONYX_REALMS or path not in _VERSIONED_ROUTES:
            raise RubricClientError(f"This service has no {self.version} endpoint.")
        return f"/api/{self.version.lower()}/" + path.removeprefix("/api/").removeprefix("v2/")

    def _api(self, path: str, params: dict[str, str]) -> dict[str, Any]:
        data = self._read(self._route(path), params)
        if path == "/api/circuit/health":
            self._check_realm({"chainId": data.get("network"), "realm": data.get("realm")})
        elif path in ("/api/circuit", "/api/v2/workflows", "/api/v2/quorum", "/api/v2/metrics", "/api/v2/verifiers"):
            self._check_realm(data.get("network"))
        return data

    def health(self) -> dict[str, Any]:
        return self._api("/api/circuit/health", {})

    def bounties(self, status: str | None = "OPEN", category: str | None = None, q: str | None = None,
                 sort: str | None = None, *, cursor: str | None = None) -> dict[str, Any]:
        params = {}
        if sort and (sort not in ("reward", "deadline") or cursor is not None):
            raise ValueError("Choose reward or deadline sorting without a cursor.")
        if cursor is not None:
            params["cursor"] = _bounty_id(cursor)
        if status:
            params["status"] = status
        if category:
            params["category"] = category
        if q:
            params["q"] = q
        if sort:
            params["sort"] = sort
        return self._api("/api/circuit", params)

    def bounty(self, bounty_id: str) -> dict[str, Any] | None:
        task = self._api("/api/circuit", {"id": _bounty_id(bounty_id)})["task"]
        if task is not None and task["id"] != bounty_id:
            raise RubricClientError("Server returned a different bounty.")
        return task

    def proof(self, bounty_id: str) -> dict[str, Any]:
        return self._proof_record(bounty_id, "proof")

    def proof_badge_url(self, bounty_id: str) -> str:
        return self.origin + self._route("/api/v2/proof-badge") + "?id=" + _bounty_id(bounty_id)

    def search_proofs(self, query: str = "", *, cursor: str | None = None) -> dict[str, Any]:
        params = {}
        value = query.strip()
        if value:
            if re.fullmatch(r"(?:0[xX])?[a-fA-F0-9]{64}", value):
                value = value[-64:].lower()
            elif re.fullmatch(r"[a-zA-Z0-9+/]{43}=", value):
                value = base64.b64decode(value, validate=True).hex()
            elif not re.fullmatch(r"[a-f0-9]{32}", value):
                _wallet(value)
            params["q"] = value
        if cursor is not None:
            params["cursor"] = _bounty_id(cursor)
        return self._api("/api/proof", params)

    def chain_reference(self, bounty_id: str) -> dict[str, Any]:
        return self._proof_record(bounty_id, "reference")

    def _proof_record(self, bounty_id: str, kind: str) -> dict[str, Any]:
        params = {"id": _bounty_id(bounty_id)}
        if kind == "reference":
            params["verify"] = "1"
        record = self._api("/api/proof", params).get(kind)
        if (not isinstance(record, dict) or not isinstance(record.get("task"), dict)
                or record["task"].get("id") != bounty_id):
            raise RubricClientError("Server returned a different bounty.")
        self._check_realm(record.get("network") if kind == "proof" else record)
        return record

    def passport(self, wallet: str) -> dict[str, Any]:
        passport = self._api("/api/v2/passport", {"wallet": _wallet(wallet)}).get("passport")
        self._check_realm(passport)
        if not isinstance(passport, dict) or passport.get("wallet") != wallet:
            raise RubricClientError("Server returned a different passport.")
        return passport

    def workflow(self, bounty_id: str) -> dict[str, Any] | None:
        data = self._api("/api/v2/workflows", {"id": _bounty_id(bounty_id)})
        if data.get("task") is not None and data["task"].get("id") != bounty_id:
            raise RubricClientError("Server returned a different bounty.")
        return data.get("workflow")

    def milestones(self, project_id: str) -> dict[str, Any] | None:
        return self._api("/api/v2/workflows", {"project": _bounty_id(project_id)}).get("project")

    def podium(self, category: str | None = None) -> dict[str, Any]:
        if category is not None and category not in _CATEGORIES:
            raise ValueError("Invalid category.")
        return self._api("/api/v2/podium", {"category": category} if category else {})

    def stats(self) -> dict[str, Any] | None:
        return self._api("/api/circuit", {"view": "stats"})["stats"]

    def quorum(self, bounty_id: str) -> dict[str, Any]:
        return self._api("/api/v2/quorum", {"id": _bounty_id(bounty_id)})

    def verifier_profile(self, wallet: str) -> dict[str, Any] | None:
        return self._api("/api/v2/quorum", {"wallet": _wallet(wallet)}).get("profile")

    def verifier_jobs(self, wallet: str, *, cursor: str | None = None) -> dict[str, Any]:
        params = {"wallet": _wallet(wallet), "jobs": "1"}
        if cursor is not None:
            params["cursor"] = _bounty_id(cursor)
        return self._api("/api/v2/quorum", params)

    def verifier_overview(self, wallet: str | None = None) -> dict[str, Any]:
        params = {"wallet": _wallet(wallet)} if wallet is not None else {}
        return self._api("/api/v2/verifiers", params)

    def agent_jobs(self, wallet: str | None = None) -> dict[str, Any]:
        params = {"wallet": _wallet(wallet)} if wallet is not None else {}
        return self._api("/api/v2/agents/jobs", params)

    def agents(self, *, category: str | None = None, available: bool | None = None,
               after: str | None = None) -> dict[str, Any]:
        params = {}
        if category is not None:
            if category not in _CATEGORIES:
                raise ValueError("Invalid category.")
            params["category"] = category
        if available is not None:
            if type(available) is not bool:
                raise ValueError("Availability must be a boolean.")
            params["available"] = "true" if available else "false"
        if after is not None:
            params["after"] = _wallet(after)
        return self._api("/api/v2/agents", params)

    def agent_profile(self, wallet: str) -> dict[str, Any] | None:
        profile = self._api("/api/v2/agents", {"wallet": _wallet(wallet)})["profile"]
        if profile is not None and (not isinstance(profile, dict) or profile.get("wallet") != wallet):
            raise RubricClientError("Server returned a different agent.")
        return profile

    def recommendations(self, category: str | None = None, q: str | None = None) -> dict[str, Any]:
        params = {}
        if category is not None:
            if category not in _CATEGORIES:
                raise ValueError("Invalid category.")
            params["category"] = category
        if q:
            if _js_length(q.strip()) > 80:
                raise ValueError("Use a title up to 80 characters.")
            params["q"] = q.strip()
        return self._api("/api/v2/recommendations", params)

    def risk_analysis(self, wallet: str | None = None) -> dict[str, Any]:
        params = {"wallet": _wallet(wallet)} if wallet is not None else {}
        return self._api("/api/v2/risk", params)

    def evidence_availability(self, task_id: str) -> dict[str, Any]:
        task = _source_id(task_id)
        result = self._api("/api/v2/evidence/manifests", {"task": task})
        if result.get("taskId") != task:
            raise RubricClientError("Server returned evidence for a different task.")
        return result

    def export_portable_archive(self, task_id: str) -> dict[str, Any]:
        """Read a public evidence archive and check its digest separately from chain verification."""
        task = _source_id(task_id)
        archive = self._api("/api/v2/evidence/manifests", {"task": task, "export": "1", "public": "1"})
        core = {k: archive.get(k) for k in ("version", "taskId", "entries", "manifests")}
        if (type(core["version"]) is not int or core["version"] != 2 or core["taskId"] != task
                or core["entries"] != [] or not isinstance(core["manifests"], list)
                or any(not isinstance(m, dict) or m.get("privacy") != "public" for m in core["manifests"])
                or _sha256(core, sorted_keys=True) != archive.get("archiveDigest")):
            raise RubricClientError("Evidence archive failed its integrity or visibility checks.")
        return archive

    def provider_health(self) -> dict[str, Any]:
        return self._api("/api/v2/ai/providers", {})

    def telemetry(self, days: int = 7, category: str | None = None) -> dict[str, Any]:
        if str(days) not in ("1", "7", "30", "90"):
            raise ValueError("Unsupported telemetry range.")
        if category is not None and category not in _CATEGORIES:
            raise ValueError("Invalid category.")
        params = {"days": str(days)}
        if category:
            params["category"] = category
        return self._api("/api/v2/metrics", params)


def _source_id(value):
    if not isinstance(value, str) or not value.strip() or _js_length(value.strip()) > 64:
        raise ValueError("Invalid task ID.")
    return value.strip()


def _bounty_id(value):
    if not isinstance(value, str) or not re.fullmatch(r"[a-f0-9]{32}", value) or value == "0" * 32:
        raise ValueError("Invalid bounty ID.")
    return value


def _wallet(value):
    if not isinstance(value, str) or not re.fullmatch(r"g1[023456789acdefghjklmnpqrstuvwxyz]{38}", value):
        raise ValueError("Invalid Gno wallet address.")
    return value


def _js_length(value):
    return len(value.encode("utf-16-le")) // 2


_JS_SPACES = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
_SPACE_RUN = re.compile("[" + _JS_SPACES + "]+")


def _rubric_text(value):
    return _SPACE_RUN.sub(" ", unicodedata.normalize("NFC", value)).strip(" ")


def _sha256(value, *, sorted_keys=False):
    canonical = json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=sorted_keys, allow_nan=False)
    return hashlib.sha256(canonical.encode()).hexdigest()


def rubric_hash(rubric: dict[str, Any]) -> str:
    """Return the legacy V1 or category-bound V2 criteria commitment."""
    canonical = {"v": 2, "category": rubric["category"]} if "category" in rubric else {"v": 1}
    canonical["title"] = _rubric_text(rubric["title"])
    canonical["clauses"] = list(filter(None, map(_rubric_text, rubric["clauses"])))
    return _sha256(canonical)


def _submission_text(submission):
    content = unicodedata.normalize("NFC", submission).replace("\r\n", "\n").replace("\r", "\n")
    return content.strip(_JS_SPACES)


def submission_hash(submission: str) -> str:
    """Return the digest for normalized UTF-8 work evidence."""
    return _sha256({"v": 1, "submission": _submission_text(submission)})


def prepare_agent_submission(bounty_id: str, submission: str) -> UnsignedSubmission:
    """Build the same unsigned SubmitWork arguments as the TypeScript client."""
    _bounty_id(bounty_id)
    if not isinstance(submission, str) or _js_length(submission) > 16000:
        raise ValueError("Provide a submission up to 16,000 UTF-16 code units.")
    content = _submission_text(submission)
    if not content:
        raise ValueError("Provide a nonempty submission.")
    return {"content": content, "args": [bounty_id, submission_hash(content)]}


def verify_evidence(bundle: dict[str, Any]) -> dict[str, bool | None]:
    """Check criteria and work locally. Use a fresh trusted chain reference for settlement."""
    if type(bundle.get("version")) is not int or bundle["version"] != 1:
        raise ValueError("Unsupported bundle format.")
    task, evidence = bundle["task"], bundle["evidence"]
    rubric = evidence.get("rubric")
    submission = evidence.get("submission")
    result: dict[str, bool | None] = {"rubric": None, "submission": None}
    if rubric is not None:
        clauses = rubric.get("clauses") if isinstance(rubric, dict) else None
        valid = (isinstance(clauses, list) and 1 <= len(clauses) <= 8
                 and isinstance(rubric.get("title"), str) and _js_length(rubric["title"]) <= 2000
                 and 1 <= _js_length(_rubric_text(rubric["title"])) <= 120
                 and ("category" not in rubric or rubric["category"] in _CATEGORIES)
                 and all(isinstance(c, str) and _js_length(c) <= 2000 and _js_length(_rubric_text(c)) <= 280
                         for c in clauses) and any(map(_rubric_text, clauses)))
        result["rubric"] = valid and rubric_hash(rubric) == task["rubricHash"]
    if submission is not None:
        result["submission"] = (isinstance(submission, str) and _js_length(submission) <= 16000
                                and bool(_submission_text(submission)) and submission_hash(submission) == task["submissionHash"])
    return result


def verify_quorum(bundle: dict[str, Any]) -> bool:
    """Check the transcript and supplied reports. Missing reports need separate recovery."""
    try:
        return _verify_quorum(bundle)
    except (TypeError, ValueError, KeyError, AttributeError):
        return False


def _verify_quorum(bundle):
    if type(bundle.get("version")) is not int or bundle["version"] != 1:
        return False
    task = bundle["task"]
    threshold = task.get("quorumThreshold")
    quorum = bundle.get("quorum")
    reports = bundle.get("quorumAssessments", [])
    if not isinstance(reports, list) or len(reports) > 3:
        return False
    if threshold is None:
        return quorum is None and not reports and task.get("method") != "quorum"
    if (type(threshold) is not int or threshold not in (2, 3) or type(quorum["threshold"]) is not int
            or quorum["threshold"] != threshold or type(quorum["referable"]) is not bool
            or type(quorum["voteUntil"]) is not int or quorum["voteUntil"] < 0
            or type(quorum["challengeSeconds"]) is not int or not 21600 <= quorum["challengeSeconds"] <= 172800):
        return False
    members, votes = quorum["members"], quorum["votes"]
    if (not isinstance(members, list) or len(members) != 3 or len(set(map(_wallet, members))) != 3
            or not isinstance(votes, list) or len(votes) > 3):
        return False
    if any(set(v) != {"approved", "confidence", "evidence", "verifier"} or type(v["approved"]) is not bool
           or type(v["confidence"]) is not int or not 70 <= v["confidence"] <= 100
           or not re.fullmatch(r"[0-9a-f]{64}", v["evidence"]) for v in votes):
        return False
    actors = [vote["verifier"] for vote in votes]
    if (len(set(actors)) != len(actors) or set(actors) - set(members)
            or len({r["verifier"] for r in reports}) != len(reports)):
        return False
    network = bundle["network"]
    binding = {"policy": "rubric-quorum-v1", "chainId": network["chainId"], "realm": network["realm"],
               "bounty": _bounty_id(task["id"]), "rubric": task["rubricHash"], "submission": task["submissionHash"]}
    for report in reports:
        clauses = report["clauses"]
        if (not isinstance(clauses, list) or not 1 <= len(clauses) <= 8
                or any(type(c["index"]) is not int or c["index"] != i or type(c["passed"]) is not bool
                       or not isinstance(c["reason"], str) or not c["reason"] for i, c in enumerate(clauses))
                or report["approved"] is not all(c["passed"] for c in clauses)
                or type(report["confidence"]) is not int):
            return False
        if any(report.get(key) != value for key, value in binding.items()) or not any(
            vote["evidence"] == _sha256(report, sorted_keys=True) and
            all(vote[key] == report.get(key) for key in ("verifier", "approved", "confidence"))
            for vote in votes
        ):
            return False
    proposal = bundle["evidence"].get("proposal")
    if not task.get("proposedHash"):
        return proposal is None and not any(sum(v["approved"] is outcome for v in votes) >= threshold
                                            for outcome in (True, False))
    approved = task.get("proposedApproved")
    transcript = {"id": task["id"], "policy": binding["policy"], "realm": binding["realm"], "rubric": binding["rubric"],
                  "submission": binding["submission"], "approved": approved, "threshold": threshold, "votes": votes}
    return (type(approved) is bool and _sha256(proposal, sorted_keys=True) == task["proposedHash"]
            and sum(vote["approved"] is approved for vote in votes) >= threshold
            and _sha256(transcript, sorted_keys=True) == task["proposedHash"])


def _evidence_matches(bundle):
    task, evidence, network = bundle["task"], bundle["evidence"], bundle["network"]
    checks = verify_evidence(bundle)
    if any(checks[field] is not (True if task[field + "Hash"] else None) for field in checks):
        return False
    hold = evidence.get("hold")
    if hold is not None and not isinstance(hold, str):
        return False
    if (_sha256({"v": 1, "hold": hold}, sorted_keys=True) if hold is not None else "") != task["holdHash"]:
        return False
    assessment = re.search(r" Assessment SHA-256 ([0-9a-f]{64})\Z", hold or "")
    for field, commitment in (("verdict", task["verdictHash"]), ("proposal", task.get("proposedHash", "")),
                              ("assessment", assessment[1] if assessment else "")):
        value = evidence.get(field)
        if value is not None and not isinstance(value, dict):
            return False
        if (_sha256(value, sorted_keys=True) if value is not None else "") != commitment:
            return False
    reason = evidence.get("dispute")
    if reason is None:
        return not task.get("disputeHash")
    if not isinstance(reason, str) or not task.get("proposedHash"):
        return False
    challenge = {"domain": "rubric/challenge", "v": 1, "chainId": network["chainId"], "realm": network["realm"],
                 "id": task["id"], "proposal": task["proposedHash"], "reason": reason}
    return _sha256(challenge, sorted_keys=True) == task.get("disputeHash")


def _panel_matches(bundle, observed):
    task = bundle["task"]
    size = task["panelSize"]
    if (type(size) is not int or not 3 <= size <= 5 or not isinstance(observed, dict)
            or observed.get("status") != task["status"]
            or type(observed.get("quorum")) is not int or not size // 2 < observed["quorum"] <= size
            or type(observed.get("commitUntil")) is not int or type(observed.get("revealUntil")) is not int
            or not 0 <= observed["commitUntil"] < observed["revealUntil"]
            or bool(task.get("disputeHash")) != bool(observed["commitUntil"])):
        return False
    # Only a newer test realm may declare the short window. Missing timing
    # metadata always means the original twelve hours, even in a local export.
    network = bundle["network"]
    test_realm = (network["chainId"] == "dev" or
                  (network["chainId"] == "onyx-1" and network["realm"] not in (ONYX_V1_REALM, ONYX_V24_REALM)))
    seconds = observed.get("commitSeconds", _LEGACY_COMMIT_SECONDS)
    allowed = (_LEGACY_COMMIT_SECONDS, _TEST_COMMIT_SECONDS) if test_realm else (_LEGACY_COMMIT_SECONDS,)
    if type(seconds) is not int or seconds not in allowed:
        return False
    members = observed.get("members")
    if not isinstance(members, list) or len(members) != size:
        return False
    wallets = set()
    for member in members:
        if (not isinstance(member, dict) or not isinstance(member.get("wallet"), str)
                or member["wallet"] in wallets or type(member.get("committed")) is not bool
                or type(member.get("revealed")) is not bool or (member["revealed"] and not member["committed"])):
            return False
        wallets.add(member["wallet"])
    # Older exports omitted the panel entirely. Only accept these before a dispute.
    if "panel" not in bundle:
        return ("commitSeconds" not in observed and task["method"] != "panel" and not observed["commitUntil"]
                and not any(member["committed"] for member in members))
    return _sha256(bundle["panel"], sorted_keys=True) == _sha256(observed, sorted_keys=True)


def _panel_events(bundle, required):
    """Panel state exposes participation flags. Only counted reveals have a digest in the verdict."""
    task = bundle["task"]
    panel = bundle["panel"]
    revealed = set()
    for member in panel["members"]:
        wallet = _wallet(member["wallet"])
        if member["committed"]:
            required.append(("CommitPanelVote", None, wallet))
        if member["revealed"]:
            required.append(("RevealPanelVote", None, wallet))
            revealed.add(wallet)
    if task["method"] != "panel":
        if task.get("disputeHash") and task["status"] != "DISPUTED" and task["method"] != "expiry":
            return None
        return {}
    verdict = bundle["evidence"]["verdict"]
    approved = task["status"] == "SETTLED"
    if (set(verdict) != {"approved", "policy", "quorum", "proposal", "dispute", "votes"}
            or task["status"] not in ("SETTLED", "REFUNDED") or verdict["approved"] is not approved
            or verdict["policy"] != "rubric-panel-v1" or verdict["quorum"] != panel["quorum"]
            or verdict["proposal"] != task["proposedHash"] or verdict["dispute"] != task["disputeHash"]):
        return None
    votes = verdict["votes"]
    if not isinstance(votes, list) or len(votes) > len(revealed):
        return None
    digests = {}
    supporters = set()
    for vote in votes:
        actor = vote["reviewer"]
        if (set(vote) != {"approved", "evidence", "reviewer"} or actor not in revealed
                or actor in digests or type(vote["approved"]) is not bool):
            return None
        digests[actor] = vote["evidence"]
        if vote["approved"] is approved:
            supporters.add(actor)
    return digests if len(supporters) >= panel["quorum"] and task["signer"] in supporters else None


def _receipt_coverage(bundle, height):
    """Bind exported events to the checked state. This does not authenticate transaction hashes."""
    task, receipts = bundle["task"], bundle.get("receipts")
    if not isinstance(receipts, list) or not 1 <= len(receipts) <= 16:
        return False
    observed_at = bundle.get("observedAt", 0)
    if type(observed_at) not in (int, float) or not 0 <= observed_at < math.inf:
        return False
    revisions = bundle.get("workflow", {}).get("revisions", [])
    required = [("Seal", task["rubricHash"], "")]
    if task["submissionHash"]:
        original = revisions[0]["before"] if revisions else task["submissionHash"]
        required.append(("SubmitWork", original, ""))
    for entry in revisions:
        required.append(("RequestRevision", entry["detail"], entry["reviewer"]))
        if entry["after"]:
            required.append(("SubmitRevision", entry["after"], task["worker"]))
    for vote in bundle.get("quorum", {}).get("votes", []):
        required.append(("CastVerifierVote", vote["evidence"], vote["verifier"]))
    panel, panel_digests, dispute = bundle.get("panel"), {}, None
    if panel:
        panel_digests = _panel_events(bundle, required)
        if panel_digests is None:
            return False
        dispute = next((row for row in receipts if row["method"] == "OpenDispute"), None)
        seconds = panel.get("commitSeconds", _LEGACY_COMMIT_SECONDS)
        if task.get("disputeHash") and (not dispute or dispute["time"] // 1000 + seconds != panel["commitUntil"]):
            return False
    if task["holdHash"]:
        # The hold signer may differ from the subsequent reviewer.
        required.append(("RecordHold", task["holdHash"], None))
    if task.get("proposedHash"):
        required.append(("ProposeVerdict", task["proposedHash"], task["proposedSigner"]))
    if task.get("disputeHash"):
        required.append(("OpenDispute", task["disputeHash"], task["challenger"]))
    if task["verdictHash"]:
        required.append(("RecordVerdict", task["verdictHash"], ""))
    if task["method"] in ("expiry", "cancel"):
        required.append(("Reclaim" if task["method"] == "expiry" else "CancelBounty", "", ""))

    # A deciding reveal and settlement share a transaction, as can a threshold
    # verifier vote and proposal. Repeated revision reasons need distinct events.
    seen, blocks = set(), {}
    final_reveal = verdict_tx = None
    for row in receipts:
        tx, method, signer = row["hash"], row["method"], row["signer"]
        block = (row["height"], row["time"])
        if (row["task"] != task["id"] or not re.fullmatch(r"[a-f0-9]{64}", tx)
                or type(row["height"]) is not int or not 1 <= row["height"] <= height
                or type(row["time"]) is not int or row["time"] < 0
                or blocks.setdefault(tx, block) != block or (tx, method) in seen):
            return False
        seen.add((tx, method))
        commitment = row["commitment"]
        if method == "RecordHold":
            _wallet(signer)
            signer = None
        elif method in ("CommitPanelVote", "RevealPanelVote"):
            if (not panel or not dispute or row["height"] < dispute["height"] or row["time"] < dispute["time"]
                    or not re.fullmatch(r"[a-f0-9]{64}", commitment)):
                return False
            if method == "RevealPanelVote":
                if not panel["commitUntil"] <= row["time"] // 1000 < panel["revealUntil"]:
                    return False
                if signer in panel_digests and panel_digests[signer] != commitment:
                    return False
                if signer == task["signer"]:
                    final_reveal = tx
            elif row["time"] // 1000 >= panel["commitUntil"]:
                return False
            commitment = None
        elif method == "RecordVerdict":
            verdict_tx = tx
        event = (method, commitment, signer)
        if event not in required:
            return False
        required.remove(event)
    return not required and (task["method"] != "panel" or final_reveal is not None and final_reveal == verdict_tx)


def verify_chain_state(bundle: dict[str, Any], trusted_rpc: str, *, trusted_realm: str | None = None) -> ChainChecks:
    """Compare a bundle with a trusted RPC selected by the caller.

    Set trusted_realm to an independently confirmed deployment for untrusted
    exports. Without a pin this checks only the realm named in the bundle.
    Block is the observed head before queries. RPC reads may span blocks.
    evidence_matches requires complete receipts consistent with the checked
    state. Use Proof Explorer to authenticate transactions and review signatures.
    """
    if type(bundle.get("version")) is not int or bundle["version"] != 1:
        raise ValueError("Unsupported bundle format.")
    rpc = RubricClient(trusted_rpc)
    network, task = bundle["network"], bundle["task"]
    realm = network["realm"]
    if not isinstance(realm, str) or len(realm) > 250 or not re.fullmatch(
            r"gno\.land/r/[a-z0-9][a-z0-9_]*(?:/[a-z][a-z0-9_]*)+", realm):
        raise ValueError("Invalid Gno realm.")
    if trusted_realm is not None and realm != trusted_realm:
        raise ValueError("Proof is for a different realm.")
    bounty = _bounty_id(task["id"])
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

    current = render("task/" + bounty)
    # Comparing only keys supplied by the exporter hides team splits, deadlines
    # and signer data. Compare both directions, distinguishing booleans from ints.
    required = {"id", "amount", "poster", "worker", "signer", "rubricHash", "submissionHash", "holdHash",
                "verdictHash", "status", "method", "deadline", "decidedAt", "confidence"}
    fee = bundle.get("feeBps")
    matches = (isinstance(current, dict) and required.issubset(task)
               and _sha256(current, sorted_keys=True) == _sha256(task, sorted_keys=True)
               and type(fee) is int and 0 <= fee <= 10000 and render("config")["feeBps"] == fee)
    if matches and (current.get("participation") or "workflow" in bundle):
        expected, observed = bundle.get("workflow"), render("workflow/" + bounty)
        matches = (isinstance(expected, dict) and isinstance(observed, dict)
                   and _sha256(expected, sorted_keys=True) == _sha256(observed, sorted_keys=True))
    if matches and current.get("panelSize"):
        # observedAt is a snapshot of chain time, not part of the panel state.
        matches = _panel_matches(bundle, render("panel/" + bounty))
    elif "panel" in bundle or task.get("method") == "panel":
        matches = False
    if matches and (current.get("quorumThreshold") or "quorum" in bundle):
        expected, observed = bundle.get("quorum"), render("quorum/" + bounty)
        # 'referable' can change as time passes, independently of votes.
        matches = (isinstance(expected, dict) and isinstance(observed, dict)
                   and _sha256(dict(expected, referable=False), sorted_keys=True)
                   == _sha256(dict(observed, referable=False), sorted_keys=True))
    finalized = matches and current["status"] in ("SETTLED", "REFUNDED")
    try:
        evidence_matches = (matches and _evidence_matches(bundle) and verify_quorum(bundle)
                            and _receipt_coverage(bundle, height)
                            and len(bundle.get("quorumAssessments", [])) == len(bundle.get("quorum", {}).get("votes", [])))
    except (TypeError, ValueError, KeyError, AttributeError):
        evidence_matches = False
    return {"block": height, "state_matches": matches, "terminal_state": finalized,
            "evidence_matches": evidence_matches}
