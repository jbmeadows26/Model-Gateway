"""Trusted regression: existing verify() permits case/whitespace self-review."""
import unittest
from queue import Task, claim, verify

class IndependentReviewRegression(unittest.TestCase):
    def test_identity_aliases_are_not_independent(self):
        head = "a" * 40
        t = claim(Task("actual-review-defect"), "DevUser", head)
        for reviewer in ("devuser", "DEVUSER", " DevUser ", "DevUser"):
            with self.subTest(reviewer=reviewer), self.assertRaises(ValueError):
                verify(t,"DevUser",head,reviewer=reviewer,reviewed_head=head,ci_head=head,
                       ci_pass=True,review_pass=True,real_evidence=True,evidence_id="fixture")
        self.assertEqual(verify(t,"DevUser",head,reviewer="IndependentQA",
                         reviewed_head=head,ci_head=head,ci_pass=True,review_pass=True,
                         real_evidence=True,evidence_id="fixture").state,"verified")

if __name__ == "__main__":
    unittest.main()
