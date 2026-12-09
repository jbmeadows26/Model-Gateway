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

    def test_capture_requires_exact_repository_run_and_attempt(self):
        from ci_event_router import capture,PATH,REPO
        head="a"*40
        class API:
            def __init__(self):
                self.run=dict(id=123,head_sha=head,run_attempt=1,head_branch="engineering/control-plane",event="push",path=PATH,repository={"full_name":REPO},head_repository={"full_name":REPO})
                self.jobs=[dict(id=i,run_id=123,run_attempt=1,head_sha=head,name=name,status="completed",conclusion="success",steps=[{"name":s,"conclusion":"success"} for s in STEPS[name]]) for i,name in enumerate(STEPS,1)]
            def request(self,method,url):
                self.assert_read(method)
                return {"total_count":len(self.jobs),"jobs":self.jobs} if "/jobs?" in url else self.run
            def assert_read(self,method):
                if method!="GET": raise AssertionError("unexpected mutation")
        a=API()
        self.assertEqual(len(capture(a,(123,head,1))),2)
        a.jobs[0]["run_attempt"]=2
        with self.assertRaises(ValueError): capture(a,(123,head,1))
        a=API();a.jobs[0]["run_id"]=124
        with self.assertRaises(ValueError): capture(a,(123,head,1))
        a=API();a.jobs[1]["id"]=a.jobs[0]["id"]
        with self.assertRaises(ValueError): capture(a,(123,head,1))
        a=API();a.run["head_repository"]={"full_name":"other/repo"}
        with self.assertRaises(ValueError): capture(a,(123,head,1))
