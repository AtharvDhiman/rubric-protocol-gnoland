"""Read-only Rubric client with independent rubric and work digest checks."""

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


class RubricClient:
    def __init__(self, origin):
        parts = urlsplit(origin)
        loopback = parts.hostname in ("127.0.0.1", "localhost", "::1")
        if (not parts.hostname or parts.username or parts.password or parts.query or parts.fragment
                or parts.path not in ("", "/")
                or not (parts.scheme == "https" or (parts.scheme == "http" and loopback))):
            raise ValueError("Use an HTTPS application origin or a loopback development origin.")
        self.origin = origin.rstrip("/")
        self._opener = build_opener(_NoRedirect())

    def _read(self, path, params):
        with self._opener.open(self.origin + path + "?" + urlencode(params), timeout=12) as response:
            payload = response.read(300001)
        if len(payload) > 300000:
            raise ValueError("Response is larger than the proof limit.")
        return json.loads(payload)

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


def _bounty_id(value):
    if not re.fullmatch(r"[a-f0-9]{32}", value):
        raise ValueError("Invalid bounty ID.")
    return value


_JS_SPACES = re.compile(r"[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+")


def _rubric_text(value):
    return _JS_SPACES.sub(" ", unicodedata.normalize("NFC", value)).strip(" ")


def _sha256(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()


def verify_evidence(bundle):
    """Check criteria and work locally. Use a fresh trusted chain reference for settlement."""
    if bundle.get("version") != 1:
        raise ValueError("Unsupported bundle format.")
    task, evidence = bundle["task"], bundle["evidence"]
    rubric = evidence.get("rubric")
    submission = evidence.get("submission")
    result = {"rubric": None, "submission": None}
    if rubric is not None:
        canonical = {"v": 2, "category": rubric["category"]} if "category" in rubric else {"v": 1}
        canonical["title"] = _rubric_text(rubric["title"])
        canonical["clauses"] = list(filter(None, map(_rubric_text, rubric["clauses"])))
        result["rubric"] = _sha256(canonical) == task["rubricHash"]
    if submission is not None:
        content = unicodedata.normalize("NFC", submission).replace("\r\n", "\n").replace("\r", "\n")
        edges = re.compile(r"^(?:" + _JS_SPACES.pattern + r")|(?:" + _JS_SPACES.pattern + r")$")
        result["submission"] = _sha256({"v": 1, "submission": edges.sub("", content)}) == task["submissionHash"]
    return result
