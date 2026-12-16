import unittest
from prepare_evidence_review import cases_from_observations
class EvidenceReviewTests(unittest.TestCase):
    def test_claim_controls_come_from_observed_behavior(self):
        old={"missing":{"outcome":"accepted","value":{}},"plan":{"outcome":"rejected","exception":"KeyError"}}
        new={"missing":{"outcome":"rejected","exception":"ValueError"},"plan":{"outcome":"rejected","exception":"ValueError"},"null":{"outcome":"accepted","value":{}},"nullPlan":{"outcome":"accepted","value":{"action":"idle_or_blocked"}}}
        cases=cases_from_observations(old,new)
        self.assertEqual([c["expected"] for c in cases],[0,1,1,0,1,0,2,2])
        self.assertEqual(len({c["id"] for c in cases}),8)
        new["null"]["outcome"]="rejected"
        with self.assertRaises(ValueError): cases_from_observations(old,new)
