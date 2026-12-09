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
