import unittest
from github_supervisor import collect,publish,candidates,summary,TRACKS,REPO
class FakeAPI:
    def __init__(self):
        self.track=TRACKS[0];self.sha="a"*40;self.comments=[]
        self.run={"id":123,"workflow_id":5,"run_attempt":1,"head_sha":self.sha,"head_branch":self.track[2],"repository":{"full_name":REPO},"head_repository":{"full_name":REPO},"status":"completed","conclusion":"failure"}
        self.jobs=[{"id":321,"run_id":123,"run_attempt":1,"head_sha":self.sha,"status":"completed","conclusion":"failure"}]
    def call(self,method,path,query=None,body=None):
        if path.startswith("/pulls/"): return {"number":81,"state":"open","head":{"sha":self.sha,"ref":self.track[2],"repo":{"full_name":REPO}}}
        if path=="/actions/runs": return {"total_count":1,"workflow_runs":[self.run]}
        if path.endswith("/jobs"): return {"total_count":len(self.jobs),"jobs":self.jobs}
        if path=="/issues/96/comments" and method=="GET": return self.comments
        if path=="/issues/96/comments" and method=="POST":
            row={"id":len(self.comments)+1,"user":{"login":"github-actions[bot]"},"body":body};self.comments.append(row);return row
        raise AssertionError(path)
class Tests(unittest.TestCase):
    def test_exact_head_and_deduplication(self):
        a=FakeAPI();t=collect(a,a.track)
        self.assertEqual(t["runs"][0]["failed_jobs"],[321])
        self.assertEqual(publish(a,[t]),1);self.assertEqual(publish(a,[t]),0)
        self.assertIn("triage record",a.comments[0]["body"])
        self.assertIn("Green CI is not backlog acceptance",summary([t]))
    def test_stale_head_not_accepted(self):
        a=FakeAPI();a.run["head_sha"]="b"*40
        t=collect(a,a.track);self.assertEqual(t["runs"],[]);self.assertEqual(candidates([t]),[])
    def test_foreign_repo_not_accepted(self):
        a=FakeAPI();a.run["head_repository"]["full_name"]="other/repo"
        self.assertEqual(collect(a,a.track)["runs"],[])
    def test_wrong_attempt_fails_closed(self):
        a=FakeAPI();a.jobs[0]["run_attempt"]=2
        with self.assertRaises(ValueError): collect(a,a.track)
    def test_in_progress_not_exception(self):
        a=FakeAPI();a.run.update(status="in_progress",conclusion=None)
        self.assertEqual(candidates([collect(a,a.track)]),[])
    def test_success_not_acceptance(self):
        a=FakeAPI();a.run["conclusion"]="success";a.jobs[0]["conclusion"]="success"
        t=collect(a,a.track);self.assertEqual(candidates([t]),[]);self.assertIn("not backlog acceptance",summary([t]))

    def test_real_parallel_executor(self):
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=4) as pool:
            rows=list(pool.map(lambda _: collect(FakeAPI(),TRACKS[0]),range(4)))
        self.assertEqual(len(rows),4)
        self.assertTrue(all(r["runs"][0]["failed_jobs"]==[321] for r in rows))

    def test_partial_collection_preserves_independent_work(self):
        from github_supervisor import collect_all
        class MixedAPI:
            def call(self,method,path,query=None,body=None):
                self.assert_read(method)
                if path.startswith("/pulls/"):
                    pr=int(path.split("/")[-1])
                    if pr==81: raise RuntimeError("PRIVATE ERROR MUST NOT LEAK")
                    t=next(t for t in TRACKS if t[1]==pr)
                    return {"number":pr,"state":"open","head":{"sha":"a"*40,"ref":t[2],"repo":{"full_name":REPO}}}
                if path=="/actions/runs": return {"workflow_runs":[],"total_count":0}
                raise AssertionError(path)
            def assert_read(self,method):
                if method!="GET": raise AssertionError("unexpected write")
        tracks,failed=collect_all(MixedAPI())
        self.assertEqual(failed,[81])
        self.assertEqual([t["pr"] for t in tracks],[t[1] for t in TRACKS if t[1]!=81])
        self.assertIn("Incomplete coverage",summary(tracks,failed))
        self.assertIn("PR #81",summary(tracks,failed))
        self.assertNotIn("PRIVATE ERROR",summary(tracks,failed))
        self.assertEqual(candidates(tracks),[])
    def test_all_unavailable_is_not_success(self):
        from github_supervisor import collect_all
        class Unavailable:
            def call(self,*args,**kwargs): raise RuntimeError("unavailable")
        tracks,failed=collect_all(Unavailable())
        self.assertEqual(tracks,[])
        self.assertEqual(failed,[t[1] for t in TRACKS])
        self.assertIn("Incomplete coverage",summary(tracks,failed))

class EventAPI(FakeAPI):
    def __init__(self):
        super().__init__()
        self.run["name"]="Test qualification"
        self.actual=dict(self.run)
        self.current_sha=self.sha
    def call(self,method,path,query=None,body=None):
        if method!="GET": raise AssertionError("unexpected event write")
        if path=="/actions/runs/123/attempts/1": return self.actual
        if path.startswith("/pulls/"): return {"number":81,"state":"open","head":{"sha":self.current_sha,"ref":self.track[2],"repo":{"full_name":REPO}}}
        return super().call(method,path,query,body)
    def event(self):
        return {"action":"completed","repository":{"full_name":REPO},"workflow_run":self.run}

class EventTests(unittest.TestCase):
    def test_failure_routes_to_triage(self):
        from github_supervisor import verify_completed_event
        a=EventAPI()
        result=verify_completed_event(a,a.event())
        self.assertEqual(result["disposition"],"triage-required")
        self.assertEqual((result["jobs"],result["passed"]),(1,0))
    def test_success_with_skip_requires_acceptance(self):
        from github_supervisor import verify_completed_event
        a=EventAPI()
        a.run["conclusion"]=a.actual["conclusion"]="success"
        a.jobs[0]["conclusion"]="success"
        a.jobs.append(dict(a.jobs[0],id=322,conclusion="skipped"))
        result=verify_completed_event(a,a.event())
        self.assertEqual(result["disposition"],"verify-required-acceptance-evidence")
        self.assertEqual((result["jobs"],result["passed"],result["skipped"]),(2,1,1))
    def test_stale_event_never_routes(self):
        from github_supervisor import verify_completed_event
        a=EventAPI();a.current_sha="b"*40
        self.assertEqual(verify_completed_event(a,a.event())["disposition"],"stale-or-closed")
    def test_mismatched_attempt_denied(self):
        from github_supervisor import verify_completed_event
        a=EventAPI();a.actual["run_attempt"]=2
        with self.assertRaises(ValueError): verify_completed_event(a,a.event())
    def test_foreign_event_denied(self):
        from github_supervisor import verify_completed_event
        a=EventAPI();event=a.event();event["repository"]={"full_name":"other/repo"}
        with self.assertRaises(ValueError): verify_completed_event(a,event)
    def test_incomplete_jobs_denied(self):
        from github_supervisor import verify_completed_event
        a=EventAPI();a.jobs=[]
        with self.assertRaises(ValueError): verify_completed_event(a,a.event())
    def test_duplicate_job_identity_denied(self):
        from github_supervisor import verify_completed_event
        a=EventAPI();a.jobs.append(dict(a.jobs[0]))
        with self.assertRaises(ValueError): verify_completed_event(a,a.event())
