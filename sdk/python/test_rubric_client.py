import json
from pathlib import Path
import unittest
from unittest.mock import patch
import base64

from rubric_client import RubricClient, rubric_hash, submission_hash, verify_chain_state, verify_evidence, verify_quorum


def local_proof():
    fixture = Path(__file__).resolve().parents[2] / "docs" / "local-challenge-proof.json"
    return json.loads(fixture.read_text(encoding="utf8"))


class ProofTest(unittest.TestCase):
    def test_local_challenge_archive(self):
        bundle = local_proof()
        self.assertEqual(verify_evidence(bundle), {"rubric": True, "submission": True})
        bundle["evidence"]["submission"] += " edited"
        self.assertEqual(verify_evidence(bundle), {"rubric": True, "submission": False})

    def test_refuses_credentials_in_origin(self):
        with self.assertRaises(ValueError):
            RubricClient("https://user:password@example.invalid")

    def test_hash_canonicalization(self):
        self.assertEqual(rubric_hash({"title": " Résumé\n", "clauses": ["Test\r\n notes", ""]}),
                         rubric_hash({"title": "Résumé", "clauses": ["Test notes"]}))
        self.assertEqual(submission_hash("\ufeffHello\r\nWorld  "), submission_hash("Hello\nWorld"))

    def test_direct_rpc_uses_only_caller_selected_origin_and_rejects_mismatches(self):
        bundle = local_proof()
        status = {"result": {"node_info": {"network": bundle["network"]["chainId"]},
                             "sync_info": {"catching_up": False, "latest_block_height": "123"}}}
        task = bundle["task"].copy()

        def read(client, path, params):
            self.assertEqual(client.origin, "http://127.0.0.1:26657")
            if path == "/status":
                return status
            self.assertEqual(path, "/abci_query")
            self.assertEqual(bytes.fromhex(params["data"][2:]).decode(), bundle["network"]["realm"] + ":task/" + task["id"])
            data = base64.b64encode(json.dumps(task).encode()).decode()
            return {"result": {"response": {"ResponseBase": {"Data": data}}}}

        with patch.object(RubricClient, "_read", read):
            result = verify_chain_state(bundle, "http://127.0.0.1:26657")
            self.assertEqual(result, {"block": 123, "state_matches": True, "terminal_state": True, "evidence_matches": True})
            task["amount"] += 1
            self.assertFalse(verify_chain_state(bundle, "http://127.0.0.1:26657")["state_matches"])
            status["result"]["node_info"]["network"] = "wrong"
            with self.assertRaises(ValueError):
                verify_chain_state(bundle, "http://127.0.0.1:26657")
        self.assertTrue(verify_quorum(bundle))
        bundle["task"]["quorumThreshold"] = 2
        self.assertFalse(verify_quorum(bundle))


if __name__ == "__main__":
    unittest.main()
