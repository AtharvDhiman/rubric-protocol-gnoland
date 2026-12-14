import json
from pathlib import Path
import unittest

from rubric_client import RubricClient, verify_evidence


class ProofTest(unittest.TestCase):
    def test_local_challenge_archive(self):
        fixture = Path(__file__).resolve().parents[2] / "docs" / "local-challenge-proof.json"
        bundle = json.loads(fixture.read_text(encoding="utf8"))
        self.assertEqual(verify_evidence(bundle), {"rubric": True, "submission": True})
        bundle["evidence"]["submission"] += " edited"
        self.assertEqual(verify_evidence(bundle), {"rubric": True, "submission": False})

    def test_refuses_credentials_in_origin(self):
        with self.assertRaises(ValueError):
            RubricClient("https://user:password@example.invalid")


if __name__ == "__main__":
    unittest.main()
