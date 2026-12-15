import base64
from copy import deepcopy
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError

from rubric_client import (
    ONYX_V1_REALM, ONYX_V24_REALM, ONYX_V25_REALM, RubricClient, RubricClientError,
    prepare_agent_submission, rubric_hash, submission_hash,
    verify_chain_state, verify_evidence, verify_quorum,
)

ROOT = Path(__file__).resolve().parents[2]
QUORUM = "web/public/examples/local-quorum-proof.json"
REVIEW = "web/public/examples/local-review-proof.json"
RPC = "http://127.0.0.1:26657"


def local_proof(path="docs/local-challenge-proof.json"):
    return json.loads((ROOT / path).read_text(encoding="utf8"))


def panel_fixture(approved=True, *, seconds=None, network=None):
    """Model a disputed local bounty. All panel data stays in this offline unit test."""
    record = local_proof()
    task, rows = record["task"], record["receipts"]
    ruling = rows.pop()
    if network is not None:
        chain_id, realm = network
        record["network"].update(chainId=chain_id, realm=realm)
        challenge = {"domain": "rubric/challenge", "v": 1, "chainId": chain_id, "realm": realm,
                     "id": task["id"], "proposal": task["proposedHash"], "reason": record["evidence"]["dispute"]}
        digest = sha256(json.dumps(challenge, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        rows[-1]["commitment"] = task["disputeHash"] = digest
    wallets = ["g1" + letter * 38 for letter in "pqr"]
    cutoff = rows[-1]["time"] // 1000 + (43200 if seconds is None else seconds)
    members = [{"wallet": wallet, "committed": i < 2, "revealed": i < 2} for i, wallet in enumerate(wallets)]
    votes = [{"reviewer": account, "approved": approved, "evidence": submission_hash(account)}
             for account in wallets[:2]]
    verdict = {"approved": approved, "dispute": task["disputeHash"], "policy": "rubric-panel-v1",
               "proposal": task["proposedHash"], "quorum": 2, "votes": votes}
    record["evidence"]["verdict"] = verdict
    digest = sha256(json.dumps(verdict, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    task.update(method="panel", status="SETTLED" if approved else "REFUNDED", panelSize=3,
                signer=wallets[1], decidedAt=cutoff + 1, verdictHash=digest)
    record["panel"] = {"members": members, "status": task["status"], "quorum": 2, "commitUntil": cutoff,
                       "revealUntil": task["deadline"] + 604800}
    if seconds is not None:
        record["panel"]["commitSeconds"] = seconds
    record["observedAt"] = cutoff + 2
    for i, vote in enumerate(votes):
        rows.append(dict(ruling, method="CommitPanelVote", signer=vote["reviewer"], height=59 + i,
                         time=cutoff * 1000 - 2 + i, hash=str(i + 1) * 64, commitment=str(i + 3) * 64))
    for i, vote in enumerate(votes):
        rows.append(dict(ruling, method="RevealPanelVote", signer=vote["reviewer"], height=61 + i,
                         time=(cutoff + i) * 1000, hash=str(i + 5) * 64, commitment=vote["evidence"]))
    rows.append(dict(rows[-1], method="RecordVerdict", signer="", commitment=digest))
    return record


def rpc_fixture(record):
    """Serve only public chain fields of a previously recorded validator proof."""
    def read(client, path, params):
        if client.origin != RPC:
            raise AssertionError("Unexpected RPC origin")
        if path == "/status":
            head = max([123] + [item["height"] for item in record["receipts"]])
            return {"result": {"node_info": {"network": record["network"]["chainId"]},
                               "sync_info": {"catching_up": False, "latest_block_height": str(head)}}}
        if path != "/abci_query" or params["path"] != '"vm/qrender"':
            raise AssertionError("Unexpected RPC method")
        source = bytes.fromhex(params["data"][2:]).decode()
        realm = record["network"]["realm"]
        responses = {realm + ":config": {"feeBps": record["feeBps"]}}
        for key in ("task", "quorum", "workflow", "panel"):
            if key in record:
                responses[realm + ":" + key + "/" + record["task"]["id"]] = record[key]
        data = base64.b64encode(json.dumps(responses[source]).encode()).decode()
        return {"result": {"response": {"ResponseBase": {"Data": data}}}}
    return patch.object(RubricClient, "_read", read)


class ProofTest(unittest.TestCase):
    def test_versioned_routes_bind_the_proof_reference_and_all_supported_reads(self):
        for version, realm in (("V24", ONYX_V24_REALM), ("V25", ONYX_V25_REALM)):
            with self.subTest(version=version):
                self._check_routes(version, realm)

    def _check_routes(self, version, realm):
        client = RubricClient("https://example.invalid", version=version)
        network = {"chainId": "onyx-1", "realm": realm}
        prefix = f"/api/{version.lower()}/"
        bounty, worker = "a" * 32, "g1" + "p" * 38
        task = {"id": bounty}
        paths = []

        def response(path, params):
            paths.append(path)
            if path.endswith("/health"):
                return {"network": "onyx-1", "realm": realm, "callable": True}
            if path.endswith("/proof") and params.get("id"):
                if params.get("verify") == "1":
                    return {"reference": {**network, "task": task}}
                return {"proof": {"network": network, "task": task}}
            return {"task": task, "tasks": [], "network": network, "stats": {"open": 1}, "profile": None,
                    "passport": {**network, "wallet": worker, "version": 2}}

        with patch.object(client, "_read", side_effect=response) as read:
            self.assertTrue(client.health()["callable"])
            self.assertEqual(client.bounties()["network"], network)
            self.assertEqual(client.bounty(bounty), task)
            self.assertEqual(client.stats(), {"open": 1})
            self.assertEqual(client.proof(bounty)["task"], task)
            self.assertEqual(client.chain_reference(bounty)["realm"], realm)
            client.search_proofs("0x" + "F" * 64, cursor=bounty)
            read.assert_called_with(prefix + "proof", {"q": "f" * 64, "cursor": bounty})
            self.assertEqual(client.passport(worker)["version"], 2)
            client.workflow(bounty)
            client.milestones(bounty)
            client.quorum(bounty)
            client.verifier_profile(worker)
            client.verifier_jobs(worker)
            client.telemetry()
            client.podium()
            client.agent_jobs(worker)
            client.agent_profile(worker)
            client.agents(after=worker, category="Code", available=True)
            read.assert_called_with(prefix + "agents", {"after": worker, "category": "Code", "available": "true"})
            client.verifier_overview()
            client.risk_analysis()
            client.provider_health()
            client.recommendations("Code", "Check")
            self.assertEqual(client.proof_badge_url(bounty), client.origin + prefix + "proof-badge?id=" + bounty)
        self.assertEqual(paths, [prefix + suffix for suffix in (
            "circuit/health", "circuit", "circuit", "circuit", "proof", "proof", "proof",
            "passport", "workflows", "workflows", "quorum", "quorum", "quorum", "metrics", "podium",
            "agents/jobs", "agents", "agents", "verifiers", "risk", "ai/providers", "recommendations",
        )])

    def test_mismatched_network_and_invalid_inputs_fail_closed(self):
        task = {"id": "a" * 32}
        with self.assertRaises(ValueError):
            RubricClient(RPC, version="V23")
        for version, network in (
            ("V1", {"chainId": "onyx-1", "realm": ONYX_V24_REALM}),
            ("V1", {"chainId": "onyx-1", "realm": ONYX_V25_REALM}),
            ("V24", {"chainId": "onyx-1", "realm": ONYX_V1_REALM}),
            ("V24", {"chainId": "onyx-1", "realm": ONYX_V25_REALM}),
            ("V24", {"chainId": "gnoland-1", "realm": ONYX_V24_REALM}),
            ("V24", {}),
            ("V25", {"chainId": "onyx-1", "realm": ONYX_V1_REALM}),
            ("V25", {"chainId": "onyx-1", "realm": ONYX_V24_REALM}),
            ("V25", {"chainId": "gnoland-1", "realm": ONYX_V25_REALM}),
            ("V25", {}),
        ):
            client = RubricClient(RPC, version=version)
            response = {"network": network, "task": task, "proof": {"network": network, "task": task},
                        "reference": {**network, "task": task}}
            with patch.object(client, "_read", return_value=response):
                for fetch in (client.bounty, client.proof, client.chain_reference, client.workflow, client.quorum):
                    with self.subTest(version=version, network=network, fetch=fetch), self.assertRaises(RubricClientError):
                        fetch(task["id"])
        client = RubricClient(RPC, version="V24")
        with patch.object(client, "_read") as read:
            with self.assertRaises(ValueError):
                client.evidence_availability(" ")
            with self.assertRaises(ValueError):
                client.search_proofs("invalid")
            read.assert_not_called()

    def test_public_archive_integrity_and_scope(self):
        task = "b" * 32
        for version, endpoint in (("V1", "/api/v2/evidence/manifests"), ("V24", "/api/v24/evidence/manifests"),
                                  ("V25", "/api/v25/evidence/manifests")):
            client = RubricClient(RPC, version=version)
            core = {"version": 2, "taskId": task, "entries": [], "manifests": [{"privacy": "public"}]}

            def archive():
                digest = sha256(json.dumps(core, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
                return {**core, "archiveDigest": digest}

            with self.subTest(version=version), patch.object(client, "_read", return_value=archive()) as read:
                self.assertEqual(client.evidence_availability(task)["taskId"], task)
                self.assertEqual(client.export_portable_archive(task), archive())
                read.assert_called_with(endpoint, {"task": task, "export": "1", "public": "1"})
                read.return_value = {**archive(), "manifests": []}
                with self.assertRaises(RubricClientError):
                    client.export_portable_archive(task)
                core["manifests"][0]["privacy"] = "restricted"
                read.return_value = archive()
                with self.assertRaises(RubricClientError):
                    client.export_portable_archive(task)
                with self.assertRaises(RubricClientError):
                    client.evidence_availability("a" * 32)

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

    def test_panel_snapshot_and_legacy_unvoted_export(self):
        record = panel_fixture()
        panel = record["panel"]
        record["task"].update(method="", status="DISPUTED", decidedAt=0, signer="", verdictHash="")
        record["evidence"]["verdict"] = None
        record["receipts"] = record["receipts"][:6]
        panel["status"] = "DISPUTED"
        for member in panel["members"]:
            member["revealed"] = False
        with rpc_fixture(record):
            self.assertTrue(verify_chain_state(dict(record, observedAt=panel["commitUntil"] - .1), RPC)["evidence_matches"])
            self.assertFalse(verify_chain_state(dict(record, observedAt=True), RPC)["evidence_matches"])
            edited = deepcopy(record)
            edited["panel"]["members"][0]["committed"] = False
            self.assertFalse(verify_chain_state(edited, RPC)["state_matches"])
            edited = deepcopy(record)
            edited["panel"]["commitUntil"] += 1
            self.assertFalse(verify_chain_state(edited, RPC)["state_matches"])
            legacy = {k: v for k, v in record.items() if k not in ("panel", "observedAt")}
            legacy["receipts"] = record["receipts"][:4]
            self.assertFalse(verify_chain_state(legacy, RPC)["state_matches"])
            for member in panel["members"]:
                member["committed"] = False
            self.assertFalse(verify_chain_state(legacy, RPC)["state_matches"])
            # An earlier, unchallenged proof can omit its unused panel.
            panel.update(commitUntil=0, status="PROPOSED")
            record["task"].update(status="PROPOSED", disputeHash="", challenger="")
            record["evidence"]["dispute"] = None
            legacy["receipts"].pop()
            self.assertTrue(verify_chain_state(legacy, RPC)["evidence_matches"])
            self.assertFalse(verify_chain_state(dict(legacy, panel=None), RPC)["state_matches"])
            panel["commitSeconds"] = 300
            self.assertFalse(verify_chain_state(legacy, RPC)["state_matches"])

    def test_v25_archived_panel_is_read_only_and_pinned_to_the_correct_realm(self):
        bundle = local_proof("web/public/proofs/onyx-v25-panel.json")
        bounty = bundle["task"]["id"]
        self.assertEqual(bundle["panel"]["commitSeconds"], 300)
        client = RubricClient("https://example.invalid", version="V25")
        with patch.object(client, "_read", return_value={"proof": bundle}) as read:
            self.assertEqual(client.proof(bounty), bundle)
            read.assert_called_once_with("/api/v25/proof", {"id": bounty})
        with rpc_fixture(bundle):
            checks = verify_chain_state(bundle, RPC, trusted_realm=ONYX_V25_REALM)
            self.assertTrue(checks["state_matches"] and checks["terminal_state"] and checks["evidence_matches"])
            with self.assertRaises(ValueError):
                verify_chain_state(bundle, RPC, trusted_realm=ONYX_V24_REALM)

    def test_panel_deadline_uses_the_trusted_realms_policy(self):
        for network, seconds in ((None, 300), (("onyx-1", ONYX_V25_REALM), 300),
                                 (("onyx-1", ONYX_V24_REALM), None), (("gnoland-1", ONYX_V1_REALM), 43200)):
            record = panel_fixture(seconds=seconds, network=network)
            with self.subTest(network=network, seconds=seconds), rpc_fixture(record):
                self.assertTrue(verify_chain_state(record, RPC)["evidence_matches"])
                edited = deepcopy(record)
                edited["panel"]["commitSeconds"] = 43200 if seconds == 300 else 300
                self.assertFalse(verify_chain_state(edited, RPC)["state_matches"])
                # Moving the OpenDispute time by one second cannot move the trusted boundary.
                edited = deepcopy(record)
                edited["receipts"][3]["time"] -= 1000
                self.assertFalse(verify_chain_state(edited, RPC)["evidence_matches"])

    def test_short_panel_policy_is_explicit_and_cannot_override_a_pinned_realm(self):
        for network in (("onyx-1", ONYX_V24_REALM), ("onyx-1", ONYX_V1_REALM), ("gnoland-1", ONYX_V1_REALM)):
            record = panel_fixture(seconds=300, network=network)
            with self.subTest(network=network), rpc_fixture(record):
                self.assertFalse(verify_chain_state(record, RPC)["state_matches"])
        record = panel_fixture(seconds=300)
        with rpc_fixture(record):
            for seconds in (None, "300", 300.0, True, 0, -1, 299, 301):
                record["panel"]["commitSeconds"] = seconds
                with self.subTest(seconds=seconds):
                    self.assertFalse(verify_chain_state(record, RPC)["state_matches"])
            del record["panel"]["commitSeconds"]
            self.assertFalse(verify_chain_state(record, RPC)["evidence_matches"])

    def test_panel_commit_reveal_and_atomic_settlement(self):
        for approved, seconds in ((True, None), (False, None), (True, 300), (False, 300)):
            record = panel_fixture(approved, seconds=seconds)
            rows = record["receipts"]
            with self.subTest(approved=approved, seconds=seconds), rpc_fixture(record):
                self.assertTrue(verify_chain_state(dict(record, receipts=rows[::-1]), RPC)["evidence_matches"])
                for i in range(4, len(rows)):
                    edited = dict(record, receipts=rows[:i] + rows[i + 1:])
                    self.assertFalse(verify_chain_state(edited, RPC)["evidence_matches"])
                cutoff = record["panel"]["commitUntil"] * 1000
                for i, field, value in ((3, "time", rows[3]["time"] + 1000), (4, "height", rows[3]["height"] - 1),
                                        (4, "signer", rows[5]["signer"]), (5, "commitment", "invalid"),
                                        (5, "time", cutoff), (6, "time", cutoff - 1),
                                        (6, "commitment", rows[7]["commitment"]), (8, "hash", "f" * 64)):
                    edited = deepcopy(record)
                    edited["receipts"][i][field] = value
                    with self.subTest(index=i, field=field):
                        self.assertFalse(verify_chain_state(edited, RPC)["evidence_matches"])

    def test_revoked_panel_member_still_needs_both_receipts(self):
        record = panel_fixture()
        member = record["panel"]["members"][2]
        member.update(committed=True, revealed=True)
        # The realm retains participation flags even if a revoked vote no longer counts.
        rows = record["receipts"]
        rows.append(dict(rows[4], signer=member["wallet"], hash="7" * 64))
        rows.append(dict(rows[6], signer=member["wallet"], hash="8" * 64))
        with rpc_fixture(record):
            self.assertTrue(verify_chain_state(record, RPC)["evidence_matches"])
            self.assertFalse(verify_chain_state(dict(record, receipts=rows[:-1]), RPC)["evidence_matches"])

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

    def test_export_requires_each_receipt_once_even_when_two_events_share_a_transaction(self):
        for path in ("docs/local-challenge-proof.json", "docs/local-proof-example.json", REVIEW, QUORUM):
            record = local_proof(path)
            with self.subTest(path=path), rpc_fixture(record):
                receipts = list(reversed(record["receipts"]))
                self.assertTrue(verify_chain_state(dict(record, receipts=receipts), RPC)["evidence_matches"])
                changed = deepcopy(record)
                del changed["receipts"]
                self.assertFalse(verify_chain_state(changed, RPC)["evidence_matches"])
                self.assertFalse(verify_chain_state(dict(record, receipts=[]), RPC)["evidence_matches"])
                for index, row in enumerate(receipts):
                    for edited in (receipts[:index] + receipts[index + 1:], receipts + [row]):
                        with self.subTest(method=row["method"], count=len(edited)):
                            self.assertFalse(verify_chain_state(dict(record, receipts=edited), RPC)["evidence_matches"])

    def test_inconsistent_export_receipts_do_not_override_matching_state(self):
        record = local_proof(QUORUM)
        with rpc_fixture(record):
            for field, value in (("task", "b" * 32), ("commitment", "c" * 64), ("hash", "broken"),
                                 ("height", True), ("height", 999999), ("time", "1"),
                                 ("signer", record["task"]["poster"])):
                changed = deepcopy(record)
                receipt = next(row for row in changed["receipts"] if row["method"] == "CastVerifierVote")
                receipt[field] = value
                with self.subTest(field=field):
                    checks = verify_chain_state(changed, RPC)
                    self.assertTrue(checks["state_matches"])
                    self.assertFalse(checks["evidence_matches"])

    def test_repeated_revision_reasons_require_distinct_events(self):
        record = local_proof(REVIEW)
        task, receipts = record["task"], record["receipts"]
        original = next(row for row in receipts if row["method"] == "SubmitWork")
        original["commitment"] = "a" * 64
        revisions = []
        record["workflow"] = {"mode": "open", "revisions": revisions}
        for index, (before, after) in enumerate((("a" * 64, "b" * 64), ("b" * 64, task["submissionHash"]))):
            revisions.append({"before": before, "after": after, "detail": "c" * 64, "reviewer": task["signer"]})
            receipts.append(dict(original, method="RequestRevision", signer=task["signer"],
                                 commitment="c" * 64, hash=str(2 * index + 1) * 64))
            receipts.append(dict(original, method="SubmitRevision", signer=task["worker"],
                                 commitment=after, hash=str(2 * index + 2) * 64))
        with rpc_fixture(record):
            self.assertTrue(verify_chain_state(record, RPC)["evidence_matches"])
            changed = deepcopy(record)
            changed["receipts"][-2] = changed["receipts"][-4]
            self.assertFalse(verify_chain_state(changed, RPC)["evidence_matches"])

    def test_unsubmitted_refunds_require_their_terminal_event(self):
        for method, event in (("expiry", "Reclaim"), ("cancel", "CancelBounty")):
            record = local_proof("docs/local-proof-example.json")
            record["task"].update(status="REFUNDED", method=method, worker="", signer="", submissionHash="", verdictHash="")
            record["evidence"].update(submission=None, verdict=None)
            record["receipts"] = [record["receipts"][0], dict(record["receipts"][-1], method=event, commitment="")]
            with self.subTest(method=method), rpc_fixture(record):
                self.assertTrue(verify_chain_state(record, RPC)["evidence_matches"])
                edited = dict(record, receipts=record["receipts"][:1])
                self.assertFalse(verify_chain_state(edited, RPC)["evidence_matches"])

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
            return {"ok": True, "entries": [], "verifiers": [], "taskId": params.get("task")}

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
