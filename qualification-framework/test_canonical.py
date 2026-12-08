"""Synthetic contract tests, not actual inference."""
import unittest
from canonical import IDENTITIES, REJECTIONS, inventory, verify_isolation
from artifact_pilot import HEAD, REPO
class Canonical(unittest.TestCase):
    def setup_data(self):
        registry={"candidates":{k:{} for k in IDENTITIES}}
        coverage=[{"candidate":k,"state":"artifact-fixtures-verified"} for k in IDENTITIES]
        return registry,coverage
    def test_modalities_do_not_inflate_checkpoint_count(self):
        registry,coverage=self.setup_data()
        result=inventory(registry,coverage,[],[])
        self.assertEqual(result["registered_capabilities"],25)
        self.assertEqual(result["distinct_checkpoint_candidates"],21)
        self.assertEqual(result["distinct_checkpoints_with_verified_artifact_fixtures"],18)
        self.assertEqual(result["new_qualified_models"],0)
        self.assertFalse(result["qualification_count_authoritative"])
        self.assertEqual(result["evidence_state_counts"]["isolation-unverified"],4)
    def test_unknown_candidate_fails_closed(self):
        registry,coverage=self.setup_data()
        registry["candidates"]["unknown"]={}
        with self.assertRaises(ValueError): inventory(registry,coverage,[],[])
    def test_isolation_is_not_inference(self):
        key="flan-t5-small-general"
        run_id, failure_id, name=REJECTIONS[key]
        run=dict(id=run_id,head_sha=HEAD,run_attempt=1,event="pull_request",
                 path=".github/workflows/"+key+".yml",repository={"full_name":REPO},
                 head_repository={"full_name":REPO},status="completed",conclusion="success")
        job=dict(run_id=run_id,head_sha=HEAD,run_attempt=1,status="completed")
        jobs=[dict(job,name=name,conclusion="success"),dict(job,name="candidate",conclusion="skipped")]
        result=verify_isolation(key,run,jobs)
        self.assertFalse(result["actual_native_execution"])
        self.assertEqual(result["historical_failure_run"],failure_id)
        jobs[1]["conclusion"]="success"
        with self.assertRaises(ValueError):verify_isolation(key,run,jobs)
