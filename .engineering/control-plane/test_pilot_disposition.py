import unittest
from pilot_disposition import classify, transition, STEPS, TASK
class DispositionTests(unittest.TestCase):
    def test_success_requires_all_steps(self):
        job={"status":"completed","conclusion":"success","steps":[{"name":n,"conclusion":"success"} for n in STEPS]}
        self.assertEqual(classify(job),"independent_approval_required")
        job["steps"].pop()
        with self.assertRaises(ValueError): classify(job)
    def test_quality_failure_audits(self):
        job={"status":"completed","conclusion":"failure","steps":[{"name":STEPS[2],"conclusion":"failure"}]}
        self.assertEqual(classify(job),"audit_acceptance_failure")
        self.assertEqual(classify({"status":"completed","conclusion":"cancelled"}),"audit_execution_failure")
    def test_idempotent_and_no_stale_overwrite(self):
        s={"schema":1,"revision":0,"task":TASK,"outcome":None}
        a={"run":10,"attempt":1,"verified":False}
        updated=transition(s,a)
        self.assertEqual(updated["revision"],1)
        self.assertIsNone(transition(updated,a))
        with self.assertRaises(ValueError): transition(updated,{"run":9,"attempt":1})
