import unittest
from queue_executor import credentials,finish
from ledger import claim
H="a"*40
class QueueExecutorTests(unittest.TestCase):
    def test_reject_missing_credential_jobs(self):
        self.assertEqual(credentials(None,[],H)["decision"],"audit")
    def test_no_unapproved_security_promotion(self):
        s={"schema":1,"revision":0,"lease":None,"tasks":[{"id":"EG94-security-audit","priority":0,"attempts":0,"state":"ready","dependencies":[]}]}
        leased=claim(s,"owner",H,0)
        with self.assertRaises(ValueError): finish(leased,leased["lease"],{"head":H,"decision":"verified"},1)
        out=finish(leased,leased["lease"],{"head":H,"decision":"audit"},1)
        self.assertEqual(out["tasks"][0]["state"],"audit")
        self.assertIsNone(out["lease"])
    def test_no_stale_disposition(self):
        s={"schema":1,"revision":0,"lease":None,"tasks":[{"id":"EG94-credential-isolation","priority":0,"attempts":0,"state":"ready","dependencies":[]}]}
        leased=claim(s,"owner",H,0)
        with self.assertRaises(ValueError): finish(leased,leased["lease"],{"head":"b"*40,"decision":"verified"},1)
        with self.assertRaises(ValueError): finish(leased,leased["lease"],{"head":H,"decision":"verified"},900)

class CredentialAuditRecheckTests(unittest.TestCase):
    def test_only_verified_control_reopens_and_preserves_failure(self):
        from queue_executor import reopen_credential_audit,SCOPE
        s={"schema":1,"revision":4,"lease":None,"tasks":[{"id":k,"priority":0,"attempts":1,"state":"audit","dependencies":[],"evidence":{"decision":"audit","reason":"prior failure"}} for k in sorted(SCOPE)]}
        self.assertIsNone(reopen_credential_audit(s,{"decision":"audit"}))
        result=reopen_credential_audit(s,{"decision":"verified"})
        row=next(t for t in result["tasks"] if t["id"]=="EG94-credential-isolation")
        self.assertEqual(row["state"],"ready")
        self.assertEqual(row["attempts"],1)
        self.assertEqual(row["priorEvidence"],[{"decision":"audit","reason":"prior failure"}])
        self.assertEqual(result["revision"],5)
        self.assertEqual([t["state"] for t in result["tasks"] if t["id"]!="EG94-credential-isolation"],["audit","audit"])
        next(t for t in s["tasks"] if t["id"]=="EG94-credential-isolation")["attempts"]=2
        self.assertIsNone(reopen_credential_audit(s,{"decision":"verified"}))


class DispatchIdentityTests(unittest.TestCase):
    def setUp(self):
        from queue_executor import REPO
        self.run=42
        self.attempt=1
        self.r={"id":self.run,"run_attempt":self.attempt,"head_sha":H,
                "head_branch":"engineering/control-plane","event":"push",
                "path":".github/workflows/eg94-control-plane.yml",
                "repository":{"full_name":REPO},"head_repository":{"full_name":REPO}}
        self.jobs=[{"id":10,"run_id":self.run,"run_attempt":self.attempt,
                    "head_sha":H,"status":"in_progress"}]
    def request(self,method,url):
        self.assertEqual(method,"GET")
        return {"total_count":len(self.jobs),"jobs":self.jobs} if "/jobs?" in url else self.r
    def read(self):
        from queue_executor import current_jobs
        return current_jobs(self,self.run,H,self.attempt)
    def test_current_in_progress_job_permitted(self):
        self.assertEqual(self.read(),self.jobs)
    def test_foreign_head_repository_denied(self):
        self.r["head_repository"]={"full_name":"foreign/repo"}
        with self.assertRaises(ValueError): self.read()
    def test_empty_or_duplicate_jobs_denied(self):
        original=self.jobs[:]
        for rows in ([],original+original):
            with self.subTest(rows=rows):
                self.jobs=rows
                with self.assertRaises(ValueError): self.read()
    def test_wrong_run_attempt_head_or_id_denied(self):
        original=self.jobs[0]
        for field,value in (("run_id",43),("run_attempt",2),("head_sha","b"*40),("id",0),("id",True)):
            with self.subTest(field=field,value=value):
                self.jobs=[dict(original,**{field:value})]
                with self.assertRaises(ValueError): self.read()
    def test_invalid_dispatch_identity_denied_before_api(self):
        from queue_executor import current_jobs
        for run,head,attempt in ((0,H,1),(42,"bad",1),(42,H,0),(True,H,1)):
            with self.subTest(run=run,head=head,attempt=attempt):
                with self.assertRaises(ValueError): current_jobs(None,run,head,attempt)


class ExpiredAdministrativeLeaseTests(unittest.TestCase):
    def setUp(self):
        from queue_executor import SCOPE
        self.state={"schema":1,"revision":0,"lease":None,"tasks":[
            {"id":k,"priority":i,"attempts":0,"state":"ready","dependencies":[]}
            for i,k in enumerate(sorted(SCOPE))]}
        self.leased=claim(self.state,"worker",H,100)
        self.task=self.leased["lease"]["task"]
        next(t for t in self.leased["tasks"] if t["id"]==self.task)["evidence"]={"prior":"retained"}
    def test_unexpired_and_idle_untouched(self):
        from queue_executor import reconcile_expired_lease
        self.assertIsNone(reconcile_expired_lease(self.leased,101))
        self.assertIsNone(reconcile_expired_lease(self.state,1000))
    def test_expiry_releases_to_audit_preserving_evidence(self):
        from queue_executor import reconcile_expired_lease
        from ledger import plan
        import copy
        before=copy.deepcopy(self.leased)
        expiry=self.leased["lease"]["expires"]
        out=reconcile_expired_lease(self.leased,expiry)
        row=next(t for t in out["tasks"] if t["id"]==self.task)
        self.assertEqual(row["state"],"audit")
        self.assertEqual(row["attempts"],1)
        self.assertEqual(row["evidence"],{"prior":"retained"})
        self.assertEqual(row["expiredLeaseAudits"],[{"head":H,"owner":"worker","expires":expiry,"observedAt":expiry,"automaticRetry":False}])
        self.assertIsNone(out["lease"])
        self.assertEqual(out["revision"],before["revision"]+1)
        self.assertEqual(self.leased,before)
        self.assertEqual(plan(out,expiry)["action"],"claimable")
        self.assertNotEqual(plan(out,expiry)["task"],self.task)
        self.assertIsNone(reconcile_expired_lease(out,expiry))
    def test_unknown_assignment_scope_denied(self):
        from queue_executor import reconcile_expired_lease
        self.state["tasks"].append({"id":"unexpected","priority":9,"attempts":0,"state":"ready","dependencies":[]})
        with self.assertRaises(ValueError): reconcile_expired_lease(self.state,1000)
    def test_dependent_assignment_remains_blocked(self):
        from queue_executor import reconcile_expired_lease
        from ledger import plan
        for t in self.leased["tasks"]:
            if t["id"]!=self.task: t["dependencies"]=[self.task]
        now=self.leased["lease"]["expires"]
        out=reconcile_expired_lease(self.leased,now)
        self.assertEqual(plan(out,now),{"action":"idle_or_blocked"})
