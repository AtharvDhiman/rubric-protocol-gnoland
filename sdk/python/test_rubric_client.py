import base64
from copy import deepcopy
from io import BytesIO
import json
from pathlib import Path
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError

from rubric_client import (
    RubricClient, RubricClientError, prepare_agent_submission, rubric_hash, submission_hash,
    verify_chain_state, verify_evidence, verify_quorum,
)

ROOT = Path(__file__).resolve().parents[2]
QUORUM = "web/public/examples/local-quorum-proof.json"
REVIEW = "web/public/examples/local-review-proof.json"
RPC = "http://127.0.0.1:26657"


def local_proof(path="docs/local-challenge-proof.json"):
    return json.loads((ROOT / path).read_text(encoding="utf8"))


def rpc_fixture(record):
    """Serve only public chain fields of a previously recorded validator proof."""
    def read(client, path, params):
        if client.origin != RPC:
            raise AssertionError("Unexpected RPC origin")
        if path == "/status":
            return {"result": {"node_info": {"network": record["network"]["chainId"]},
                               "sync_info": {"catching_up": False, "latest_block_height": "123"}}}
        if path != "/abci_query" or params["path"] != '"vm/qrender"':
            raise AssertionError("Unexpected RPC method")
        source = bytes.fromhex(params["data"][2:]).decode()
        realm = record["network"]["realm"]
        responses = {realm + ":config": {"feeBps": record["feeBps"]}}
        for key in ("task", "quorum", "workflow"):
            if key in record:
                responses[realm + ":" + key + "/" + record["task"]["id"]] = record[key]
        data = base64.b64encode(json.dumps(responses[source]).encode()).decode()
        return {"result": {"response": {"ResponseBase": {"Data": data}}}}
    return patch.object(RubricClient, "_read", read)


class ProofTest(unittest.TestCase):
    def test_local_challenge_archive(self):
        bundle = local_proof()
        self.assertEqual(verify_evidence(bundle), {"rubric": True, "submission": True})
        bundle["evidence"]["submission"] += " edited"
        self.assertEqual(verify_evidence(bundle), {"rubric": True, "submission": False})

    def test_refuses_unsafe_origins_and_invalid_timeouts(self):
        for origin in ("https://user:password@example.invalid", "https://@example.invalid",
                       "http://example.invalid", "https://example.invalid/a", "https://example.invalid?",
                       "https://example.invalid:99999", "https://example.invalid:\n80"):
            with self.subTest(origin=origin), self.assertRaises(ValueError):
                RubricClient(origin)
        for timeout in (-1, 0, False, float("nan"), float("inf")):
            with self.subTest(timeout=timeout), self.assertRaises(ValueError):
                RubricClient(RPC, timeout=timeout)

    def test_retries_transient_read_failures_only(self):
        client = RubricClient(RPC, timeout=4, max_retries=2)
        with patch.object(client._opener, "open") as read, patch("rubric_client.time.sleep") as sleep:
            read.side_effect = [URLError("offline"), HTTPError(RPC, 503, "busy", {}, None), BytesIO(b'{"ready":true}')]
            self.assertTrue(client.bounties()["ready"])
            self.assertEqual(read.call_count, 3)
            self.assertEqual(sleep.call_count, 2)
            read.reset_mock()
            read.side_effect = TimeoutError()
            with self.assertRaises(RubricClientError):
                client.bounties()
            self.assertEqual(read.call_count, 3)
            read.reset_mock()
            read.side_effect = HTTPError(RPC, 302, "Redirect refused", {}, None)
            with self.assertRaises(RubricClientError) as exc:
                client.bounties()
            self.assertEqual(exc.exception.status, 302)
            self.assertEqual(read.call_count, 1)

    def test_bad_api_responses_are_never_accepted(self):
        client = RubricClient(RPC)
        with patch.object(client._opener, "open") as read:
            for body in (b"[]", b"{" + b" " * 300000 + b"}"):
                read.return_value = BytesIO(body)
                with self.assertRaises(ValueError):
                    client.bounties()
        other = local_proof()
        with patch.object(client, "_read", return_value={"proof": other, "reference": other, "task": other["task"]}):
            for fetch in (client.bounty, client.proof, client.chain_reference):
                with self.assertRaises(RubricClientError):
                    fetch("a" * 32)

    def test_hash_canonicalization(self):
        self.assertEqual(rubric_hash({"title": " Résumé\n", "clauses": ["Test\r\n notes", ""]}),
                         rubric_hash({"title": "Résumé", "clauses": ["Test notes"]}))
        self.assertEqual(submission_hash("\ufeffHello\r\nWorld  "), submission_hash("Hello\nWorld"))

    def test_unsigned_submission_matches_archived_commitment_and_js_limits(self):
        bundle = local_proof()
        task, submission = bundle["task"], bundle["evidence"]["submission"]
        self.assertEqual(prepare_agent_submission(task["id"], "\ufeff" + submission + "\r\n"),
                         {"content": submission, "args": [task["id"], task["submissionHash"]]})
        for text in ("", " \r\n", "\U0001f3c1" * 8001, None):
            with self.assertRaises(ValueError):
                prepare_agent_submission(task["id"], text)
        with self.assertRaises(ValueError):
            prepare_agent_submission("0" * 32, submission)

    def test_direct_rpc_uses_only_caller_selected_origin_and_rejects_mismatches(self):
        bundle = local_proof()
        with rpc_fixture(deepcopy(bundle)):
            bundle["network"]["rpc"] = "https://example.invalid"
            result = verify_chain_state(bundle, RPC, trusted_realm=bundle["network"]["realm"])
            self.assertEqual(result, {"block": 123, "state_matches": True, "terminal_state": True, "evidence_matches": True})
            with self.assertRaises(ValueError):
                verify_chain_state(bundle, RPC, trusted_realm=bundle["network"]["realm"] + "/v24")
            bundle["task"]["amount"] += 1
            self.assertFalse(verify_chain_state(bundle, RPC)["state_matches"])
            bundle["network"]["chainId"] = "wrong"
            with self.assertRaises(ValueError):
                verify_chain_state(bundle, RPC)
        self.assertTrue(verify_quorum(bundle))
        bundle["task"]["quorumThreshold"] = 2
        self.assertFalse(verify_quorum(bundle))

    def test_rejects_modified_or_omitted_chain_fields(self):
        record = local_proof(QUORUM)
        with rpc_fixture(record):
            for key in ("quorumThreshold", "signer", "deadline", "disputeHash"):
                changed = deepcopy(record)
                del changed["task"][key]
                with self.subTest(key=key):
                    self.assertFalse(verify_chain_state(changed, RPC)["state_matches"])
            changed = deepcopy(record)
            changed["feeBps"] = 0
            self.assertFalse(verify_chain_state(changed, RPC)["state_matches"])
            changed = deepcopy(record)
            changed["task"]["challenge"] = 1
            self.assertFalse(verify_chain_state(changed, RPC)["state_matches"])
            changed = deepcopy(record)
            changed["quorum"]["referable"] = True
            self.assertTrue(verify_chain_state(changed, RPC)["state_matches"])
            changed["quorum"]["voteUntil"] += 1
            self.assertFalse(verify_chain_state(changed, RPC)["state_matches"])

    def test_rejects_altered_or_missing_workflow(self):
        record = local_proof()
        record["task"]["participation"] = "selection"
        record["workflow"] = {"mode": "selection", "selected": record["task"]["worker"]}
        with rpc_fixture(record):
            self.assertTrue(verify_chain_state(record, RPC)["state_matches"])
            edited = deepcopy(record)
            edited["workflow"]["selected"] = record["task"]["poster"]
            self.assertFalse(verify_chain_state(edited, RPC)["state_matches"])
            del edited["workflow"]
            self.assertFalse(verify_chain_state(edited, RPC)["state_matches"])

    def test_challenge_hold_and_quorum_evidence(self):
        for path in ("docs/local-challenge-proof.json", "docs/local-proof-example.json", REVIEW, QUORUM):
            record = local_proof(path)
            with self.subTest(path=path), rpc_fixture(record):
                self.assertTrue(verify_chain_state(record, RPC)["evidence_matches"])
                for field, value in record["evidence"].items():
                    changed = deepcopy(record)
                    changed["evidence"][field] = None if value is not None else "uncommitted"
                    with self.subTest(field=field):
                        self.assertFalse(verify_chain_state(changed, RPC)["evidence_matches"])

    def test_verifier_checks_fail_closed(self):
        record = local_proof(QUORUM)
        self.assertTrue(verify_quorum(record))
        for key, value in (("members", [[], [], []]), ("votes", [None]), ("votes", [{"verifier": "bad"}]),
                           ("threshold", 2.0), ("challengeSeconds", 1), ("referable", 1)):
            edited = deepcopy(record)
            edited["quorum"][key] = value
            with self.subTest(key=key):
                self.assertFalse(verify_quorum(edited))
        edited = deepcopy(record)
        edited["quorumAssessments"][1] = edited["quorumAssessments"][0]
        self.assertFalse(verify_quorum(edited))
        edited = deepcopy(record)
        edited["evidence"]["proposal"]["approved"] = 1
        self.assertFalse(verify_quorum(edited))
        edited = deepcopy(record)
        edited["quorumAssessments"].pop()
        with rpc_fixture(record):
            self.assertFalse(verify_chain_state(edited, RPC)["evidence_matches"])

    def test_filters_and_verifier_pagination(self):
        client = RubricClient(RPC)
        item = local_proof()["task"]
        with patch.object(client, "_read") as read:
            client.verifier_jobs(item["worker"], cursor=item["id"])
            read.assert_called_once_with("/api/v2/quorum", {"jobs": "1", "wallet": item["worker"], "cursor": item["id"]})
            client.bounties(cursor=item["id"])
            read.assert_called_with("/api/circuit", {"status": "OPEN", "cursor": item["id"]})
            with self.assertRaises(ValueError):
                client.bounties(sort="reward", cursor=item["id"])
            with self.assertRaises(ValueError):
                client.telemetry(days=15)
            with self.assertRaises(ValueError):
                client.telemetry(category="unknown")
            with self.assertRaises(ValueError):
                client.evidence_availability("  ")

    def test_extended_sdk_queries(self):
        client = RubricClient("http://127.0.0.1:3000")
        seen = []

        def fake_read(inst, path, params):
            seen.append((path, params))
            return {"ok": True, "entries": [], "verifiers": []}

        with patch.object(RubricClient, "_read", fake_read):
            client.bounties(status="OPEN", category="Code")
            client.verifier_overview()
            client.agent_jobs()
            client.risk_analysis()
            client.evidence_availability("a" * 32)
            client.provider_health()
            client.telemetry(days=30, category="Code")

        paths = [p for p, _ in seen]
        self.assertEqual(paths, [
            "/api/circuit",
            "/api/v2/verifiers",
            "/api/v2/agents/jobs",
            "/api/v2/risk",
            "/api/v2/evidence/manifests",
            "/api/v2/ai/providers",
            "/api/v2/metrics",
        ])


if __name__ == "__main__":
    unittest.main()
