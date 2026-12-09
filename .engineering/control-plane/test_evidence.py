import unittest
from evidence import run_evidence, independent_review, BRANCH, WORKFLOW, REPO
from remediation import route
HEAD="a"*40
class API:
    def __init__(self,run=None,jobs=None,pr=None,reviews=None):
        self.run=run or {"id":123,"head_sha":HEAD,"head_branch":BRANCH,"event":"push","path":WORKFLOW,"status":"completed","conclusion":"success","repository":{"full_name":REPO}}
        self.jobs=jobs or [{"name":"unit","head_sha":HEAD,"status":"completed","conclusion":"success"}]
        self.pr=pr or {"head":{"sha":HEAD,"ref":BRANCH},"state":"open","user":{"login":"dev"}}
        self.reviews=reviews or []
    def request(self,method,url):
        if "/jobs?" in url:return {"jobs":self.jobs,"total_count":len(self.jobs)}
        if "/actions/runs/" in url:return self.run
        if "/reviews?" in url:return self.reviews
        return self.pr

class EvidenceTests(unittest.TestCase):
    def test_live_evidence_rules(self):
        a=API()
        self.assertEqual(run_evidence(a,123,HEAD,("unit",))["head"],HEAD)
        for patch in [{"head_sha":"b"*40},{"conclusion":"failure"},{"path":"wrong"},{"event":"pull_request"}]:
            with self.assertRaises(ValueError):
                run_evidence(API(run=a.run|patch),123,HEAD,("unit",))
        with self.assertRaises(ValueError):
            run_evidence(API(jobs=[a.jobs[0]|{"conclusion":"skipped"}]),123,HEAD,("unit",))
    def test_review_rules(self):
        r={"id":1,"state":"APPROVED","commit_id":HEAD,"author_association":"COLLABORATOR","user":{"login":"qa","type":"User"}}
        self.assertEqual(independent_review(API(reviews=[r]),95,HEAD,"dev")["reviewer"],"qa")
        for patch in [{"commit_id":"b"*40},{"user":{"login":"DEV","type":"User"}},{"author_association":"NONE"},{"state":"DISMISSED"}]:
            with self.assertRaises(ValueError):
                independent_review(API(reviews=[r|patch]),95,HEAD,"dev")
        with self.assertRaises(ValueError):
            independent_review(API(reviews=[r,r|{"id":2,"state":"CHANGES_REQUESTED"}]),95,HEAD,"dev")
    def test_routing(self):
        self.assertEqual(route("completed","failure","coding-pilot",1),"queue_correction")
        self.assertEqual(route("completed","failure","unit",1,True),"request_one_infrastructure_retry")
        self.assertEqual(route("completed","failure","unit",2,True),"audit")
        self.assertEqual(route("completed","success","unit",1),"request_independent_review")
        self.assertEqual(route("completed","skipped","unit",1),"not_qualified")
