import unittest
from ci_event_router import classify,merge,STEPS
class EventTests(unittest.TestCase):
    def job(self,name,statuses,conclusion="success"):
        return {"name":name,"status":"completed","conclusion":conclusion,
                "steps":[{"name":k,"conclusion":v} for k,v in zip(STEPS[name],statuses)]}
    def test_success_routes_follow_up_not_promotion(self):
        for name in STEPS:
            r=classify(self.job(name,["success"]*3))
            self.assertIn("review_required",r["decision"])
            self.assertFalse(r["promotion"])
            self.assertFalse(r["automaticRetry"])
        with self.assertRaises(ValueError):
            classify(self.job("cpu-coder-native",["success","skipped","success"]))
    def test_failed_preflight_and_native_execution_distinct(self):
        for name in STEPS:
            for vals,decision in [(["failure","skipped","skipped"],"audit_preflight"),(["success","failure","skipped"],"audit_native_execution_or_quality"),(["success","success","failure"],"audit_acceptance_failure")]:
                self.assertEqual(classify(self.job(name,vals,"failure"))["decision"],decision)
        self.assertIsNone(classify(self.job("cpu-coder-native",[],"skipped")))
    def test_queue_preserves_history_and_deduplicates(self):
        old={"schema":1,"task":"EG94-ledger-missing-lease","revision":2,"repair":{"prior":True}}
        row={"run":1,"attempt":1,"job":1,"status":"queued","decision":"audit_preflight"}
        r=merge(old,[row]);self.assertEqual(r["repair"],old["repair"])
        self.assertEqual(r["revision"],3);self.assertIsNone(merge(r,[row]))
        with self.assertRaises(ValueError):
            merge(r,[{**row,"decision":"promotion"}])
