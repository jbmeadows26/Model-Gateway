import unittest
from github_supervisor import collect,publish,candidates,summary,TRACKS,REPO
class FakeAPI:
    def __init__(self):
        self.track=TRACKS[0];self.sha="a"*40;self.comments=[];self.state="open";self.newer=None
        self.run={"id":123,"workflow_id":5,"run_attempt":1,"head_sha":self.sha,"head_branch":self.track[2],"repository":{"full_name":REPO},"head_repository":{"full_name":REPO},"status":"completed","conclusion":"failure"}
        self.jobs=[{"id":321,"run_id":123,"run_attempt":1,"head_sha":self.sha,"status":"completed","conclusion":"failure"}]
    def call(self,method,path,query=None,body=None):
        if path.startswith("/pulls/"): return {"number":81,"state":self.state,"head":{"sha":self.sha,"ref":self.track[2],"repo":{"full_name":REPO}}}
        if path=="/actions/runs":
            runs=[self.run]+([self.newer] if self.newer else [])
            return {"total_count":len(runs),"workflow_runs":runs}
        if path.endswith("/jobs"): return {"total_count":len(self.jobs),"jobs":self.jobs}
        if path=="/issues/96/comments" and method=="GET": return self.comments
        if path=="/issues/96/comments" and method=="POST":
            row={"id":len(self.comments)+1,"user":{"login":"github-actions[bot]"},"body":body};self.comments.append(row);return row
        raise AssertionError(path)
class Tests(unittest.TestCase):
    def test_primary_quota_denial_stops_further_supervisor_requests(self):
        from github_supervisor import API
        from urllib.error import HTTPError
        from unittest.mock import patch
        from email.message import Message
        headers=Message();headers["X-RateLimit-Remaining"]="0";headers["X-RateLimit-Reset"]="1797232893"
        api=API("synthetic-token")
        with patch("github_supervisor.build_opener") as opener:
            opener.return_value.open.side_effect=HTTPError("https://api.github.com",403,"Forbidden",headers,None)
            with self.assertRaises(HTTPError):api.call("GET","/actions/runs/123/attempts/1")
            with self.assertRaises(RuntimeError):api.call("GET","/actions/runs/124/attempts/1")
            with self.assertRaises(RuntimeError):api.call("POST","/issues/96/comments",body="fixture")
            self.assertEqual(opener.return_value.open.call_count,1)
    def test_nonquota_denial_does_not_become_rate_limit(self):
        from github_supervisor import API
        from urllib.error import HTTPError
        from unittest.mock import patch
        from email.message import Message
        headers=Message();headers["X-RateLimit-Remaining"]="200"
        api=API("synthetic-token")
        with patch("github_supervisor.build_opener") as opener:
            opener.return_value.open.side_effect=HTTPError("https://api.github.com",403,"Forbidden",headers,None)
            for _ in range(2):
                with self.assertRaises(HTTPError):api.call("GET","/actions/runs/123/attempts/1")
            self.assertEqual(opener.return_value.open.call_count,2)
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

class PublicationAuditTests(unittest.TestCase):
    def test_publish_rejects_advanced_head(self):
        a=FakeAPI();t=collect(a,a.track);a.sha="b"*40
        self.assertEqual(publish(a,[t]),0);self.assertEqual(a.comments,[])
    def test_publish_rejects_closed_pr(self):
        a=FakeAPI();t=collect(a,a.track);a.state="closed"
        self.assertEqual(publish(a,[t]),0);self.assertEqual(a.comments,[])
        self.assertIn("assignment map needs review",summary([collect(a,a.track)]))
    def test_publish_rejects_new_attempt(self):
        a=FakeAPI();t=collect(a,a.track);a.run["run_attempt"]=2;a.jobs[0]["run_attempt"]=2
        self.assertEqual(publish(a,[t]),0);self.assertEqual(a.comments,[])
    def test_superseding_pending_run_is_not_every_event_delivery(self):
        a=FakeAPI();t=collect(a,a.track)
        a.newer=dict(a.run,id=124,status="queued",conclusion=None)
        self.assertEqual(publish(a,[t]),0);self.assertEqual(a.comments,[])
        current=collect(a,a.track)
        self.assertEqual([r["id"] for r in current["runs"]],[124])
        self.assertIn("not guaranteed delivery",summary([current]))
    def test_polling_rejects_empty_or_duplicate_jobs(self):
        a=FakeAPI();a.jobs=[]
        with self.assertRaises(ValueError): collect(a,a.track)
        a=FakeAPI();a.jobs.append(dict(a.jobs[0]))
        with self.assertRaises(ValueError): collect(a,a.track)
    def test_uncovered_workflow_reported_and_control_plane_covered(self):
        a=FakeAPI();a.run["name"]="Unlisted workflow"
        self.assertIn("outside event allowlist",summary([collect(a,a.track)]))
        a.run["name"]="EG94 isolated control plane"
        self.assertNotIn("outside event allowlist",summary([collect(a,a.track)]))

class RepositoryIntakeTests(unittest.TestCase):
    def make_api(self):
        class RepoAPI(FakeAPI):
            def __init__(self):
                super().__init__()
                self.run.update(name="Corrective run",head_branch="repair/qwen25-general",event="push")
            def call(self,method,path,query=None,body=None):
                if path=="/actions/runs":
                    rows=[self.run] if query["status"]=="failure" and query["page"]==1 else []
                    return {"total_count":1 if query["status"]=="failure" else 0,"workflow_runs":rows}
                if path=="/actions/runs/123/attempts/1": return self.run
                return super().call(method,path,query,body)
        return RepoAPI()
    def test_repository_repair_receipt_and_dedup(self):
        from github_supervisor import repository_intake
        a=self.make_api();since="2026-12-09T00:00:00Z"
        result=repository_intake(a,since)
        self.assertEqual(result["new_receipts"][0]["issue"],78)
        self.assertEqual(result["new_receipts"][0]["failed_jobs"],[321])
        self.assertEqual(a.comments,[])
        self.assertEqual(repository_intake(a,since,write=True)["published"],1)
        self.assertEqual(repository_intake(a,since,write=True)["published"],0)
    def test_foreign_head_excluded(self):
        from github_supervisor import repository_intake
        a=self.make_api();a.run["head_repository"]={"full_name":"other/repo"}
        self.assertEqual(repository_intake(a,"2026-12-09T00:00:00Z")["inventory"],0)
    def test_unverified_jobs_not_published(self):
        from github_supervisor import repository_intake
        a=self.make_api();a.jobs=[]
        result=repository_intake(a,"2026-12-09T00:00:00Z",write=True)
        self.assertEqual(result["unverified"],[123]);self.assertEqual(a.comments,[])
    def test_pagination_fails_closed(self):
        from github_supervisor import repository_failures
        a=self.make_api()
        a.call=lambda *args,**kwargs: {"total_count":1001,"workflow_runs":[]}
        with self.assertRaises(ValueError): repository_failures(a,"2026-12-09T00:00:00Z")

class TargetedPublicationTests(unittest.TestCase):
    def test_revalidation_does_not_refetch_unrelated_jobs(self):
        class CountAPI(FakeAPI):
            def __init__(self):
                super().__init__()
                self.other=dict(self.run,id=124,workflow_id=999,conclusion="success")
                self.calls=[]
            def call(self,method,path,query=None,body=None):
                if path=="/actions/runs":
                    return {"total_count":2,"workflow_runs":[self.run,self.other]}
                if path.endswith("/jobs"):
                    self.calls.append(path)
                    if "/124/" in path:
                        return {"total_count":1,"jobs":[dict(self.jobs[0],id=322,run_id=124,conclusion="success")]}
                return super().call(method,path,query,body)
        a=CountAPI();t=collect(a,a.track)
        self.assertEqual(len(a.calls),2)
        a.calls.clear()
        self.assertEqual(publish(a,[t]),1)
        self.assertEqual(a.calls,["/actions/runs/123/attempts/1/jobs"])
        self.assertEqual(publish(a,[t]),0)
        self.assertEqual(len(a.calls),1)

class CancelledReceiptTests(unittest.TestCase):
    def test_exact_cancelled_zero_jobs_is_not_test_failure(self):
        from github_supervisor import repository_receipt
        a=RepositoryIntakeTests().make_api()
        a.run["conclusion"]="cancelled";a.jobs=[]
        r=repository_receipt(a,a.run)
        self.assertEqual(r["classification"],"cancelled-with-no-jobs")
        self.assertEqual(r["job_count"],0);self.assertEqual(r["failed_jobs"],[])
    def test_failed_run_zero_jobs_still_rejected(self):
        from github_supervisor import repository_receipt
        a=RepositoryIntakeTests().make_api();a.jobs=[]
        with self.assertRaises(ValueError): repository_receipt(a,a.run)
    def test_cancelled_inconsistent_job_total_rejected(self):
        from github_supervisor import repository_receipt
        a=RepositoryIntakeTests().make_api();a.run["conclusion"]="cancelled"
        call=a.call
        def bad(method,path,query=None,body=None):
            if path.endswith("/jobs"): return {"total_count":1,"jobs":[]}
            return call(method,path,query,body)
        a.call=bad
        with self.assertRaises(ValueError): repository_receipt(a,a.run)

class RepositoryPublicationTests(unittest.TestCase):
    def test_real_path_single_receipt_and_fresh_dedup(self):
        from github_supervisor import repository_receipt,publish_repository_receipt,existing
        a=RepositoryIntakeTests().make_api()
        e=repository_receipt(a,a.run)
        self.assertEqual(publish_repository_receipt(a,e,existing(a)),1)
        self.assertEqual(publish_repository_receipt(a,e,existing(a)),0)
        self.assertEqual(len(a.comments),1)
        self.assertIn("Historical exact-attempt evidence only",a.comments[0]["body"])


class LaunchCandidateCoverageTests(unittest.TestCase):
    def test_launch_candidate_monitored_without_acceptance_promotion(self):
        from github_supervisor import EVENT_WORKFLOWS, verify_completed_event
        track=next(t for t in TRACKS if t[1]==62)
        self.assertEqual(track[2],"feat/testing-visual-gate-local-access")
        required=["Consolidated security boundary qualification","Consolidated local license and runtime evidence","Native direct provider contract QA","Independent multimodal model coverage audit","Consolidated product dependency security qualification","Product transitive license inventory","Commercial release source and bundle qualification","Exact browser-local model inference QA","Integrated workspace cross-device QA","Cross-device inference QA","Publish independent Free Model Gateway","Marketing browser QA","Marketing preview build","Workspace functional acceptance","Extended cross-device platform QA"]
        self.assertTrue(set(required)<=EVENT_WORKFLOWS)
        class LaunchAPI(EventAPI):
            def call(self,method,path,query=None,body=None):
                if path.startswith("/pulls/"):
                    self.assert_pr_read(method,path)
                    return {"number":62,"state":"open","head":{"sha":self.current_sha,"ref":self.track[2],"repo":{"full_name":REPO}}}
                return super().call(method,path,query,body)
            def assert_pr_read(self,method,path):
                if method!="GET" or path!="/pulls/62": raise AssertionError("wrong launch PR scope")
        a=LaunchAPI();a.track=track
        a.run.update(head_branch=track[2],name="Commercial release source and bundle qualification",conclusion="success")
        a.actual=dict(a.run);a.jobs[0]["conclusion"]="success"
        snapshot=collect(a,track)
        self.assertEqual(snapshot["pr"],62);self.assertTrue(snapshot["runs"][0]["event_trigger"])
        result=verify_completed_event(a,a.event())
        self.assertEqual(result["pr"],62)
        self.assertEqual(result["disposition"],"verify-required-acceptance-evidence")
        self.assertEqual(a.comments,[])


class SharedSecurityCoverageTests(unittest.TestCase):
    def test_shared_security_workflow_is_in_event_allowlist(self):
        from github_supervisor import EVENT_WORKFLOWS
        a=FakeAPI();a.run['name']='Shared engineering security gate'
        self.assertIn(a.run['name'],EVENT_WORKFLOWS)
        self.assertTrue(collect(a,a.track)['runs'][0]['event_trigger'])


class HistoricalPublicationBudgetTests(unittest.TestCase):
    """Transport fixtures for publication bounds, not live historical posting."""
    def make_batch(self,count):
        from unittest.mock import patch
        a=RepositoryIntakeTests().make_api()
        rows=[dict(a.run,id=1000+i,run_attempt=1,head_sha="a"*40) for i in range(count)]
        # Deliberately reverse API order. A real exact identity is retained for
        # each fixture; no production or live GitHub writes occur in this test.
        def receipt(api,r):
            return dict(issue=78,id=r["id"],attempt=r["run_attempt"],head=r["head_sha"],
                        conclusion="failure",job_count=1,classification="terminal-jobs-verified",
                        failed_jobs=[r["id"]+5000])
        return a,patch("github_supervisor.repository_failures",return_value=list(reversed(rows))),patch("github_supervisor.repository_receipt",side_effect=receipt)

    def test_134_receipts_bounded_with_all_deferred_identities_visible(self):
        from github_supervisor import repository_intake,MAX_HISTORICAL_PUBLICATIONS
        a,inventory,verify=self.make_batch(134)
        with inventory,verify:
            r=repository_intake(a,"2026-12-09T00:00:00Z",write=True)
        self.assertEqual(MAX_HISTORICAL_PUBLICATIONS,5)
        self.assertEqual((r["published"],len(r["new_receipts"]),len(r["deferred"])),(5,134,129))
        self.assertEqual([x["id"] for x in r["deferred"]],list(range(1005,1134)))
        self.assertEqual(len(a.comments),5)
        self.assertFalse(r["window_delivery_guaranteed"])

    def test_next_invocation_reconciles_deferred_without_duplicate_writes(self):
        from github_supervisor import repository_intake
        a,inventory,verify=self.make_batch(7)
        with inventory,verify:
            first=repository_intake(a,"2026-12-09T00:00:00Z",write=True)
            second=repository_intake(a,"2026-12-09T00:00:00Z",write=True)
            third=repository_intake(a,"2026-12-09T00:00:00Z",write=True)
        self.assertEqual((first["published"],second["published"],third["published"]),(5,2,0))
        self.assertEqual([x["id"] for x in first["deferred"]],[1005,1006])
        self.assertEqual(second["deferred"],[])
        self.assertEqual(len(a.comments),7)
        self.assertEqual(len({x["body"] for x in a.comments}),7)

    def test_default_dry_run_retains_all_verified_receipts_without_posting(self):
        from github_supervisor import repository_intake
        a,inventory,verify=self.make_batch(134)
        with inventory,verify:
            r=repository_intake(a,"2026-12-09T00:00:00Z")
        self.assertEqual((r["published"],len(r["deferred"]),len(r["new_receipts"])),(0,134,134))
        self.assertEqual(a.comments,[])
        self.assertFalse(r["publication_enabled"])

    def test_unverified_receipt_does_not_consume_budget_or_get_published(self):
        from github_supervisor import repository_intake
        a,inventory,verify=self.make_batch(8)
        # Exercise the same verification failure path with a distinct run.
        from unittest.mock import patch
        def receipt(api,r):
            if r["id"]==1000: raise ValueError("unverified fixture")
            return dict(issue=78,id=r["id"],attempt=r["run_attempt"],head=r["head_sha"],
                        conclusion="failure",job_count=1,classification="terminal-jobs-verified",failed_jobs=[r["id"]+5000])
        with inventory,patch("github_supervisor.repository_receipt",side_effect=receipt):
            r=repository_intake(a,"2026-12-09T00:00:00Z",write=True)
        self.assertEqual(r["unverified"],[1000])
        self.assertEqual(r["published"],5)
        self.assertEqual([x["id"] for x in r["deferred"]],[1006,1007])
        self.assertNotIn("eg-supervisor:1000:", "\n".join(x["body"] for x in a.comments))


class HistoricalExpiryReconciliationTests(unittest.TestCase):
    def test_reconciliation_floor_never_moves_with_wall_clock(self):
        from github_supervisor import historical_reconciliation_start
        from unittest.mock import patch
        with patch("github_supervisor.datetime") as clock:
            clock.now.side_effect=AssertionError("wall clock cannot advance reconciliation floor")
            self.assertEqual(historical_reconciliation_start(),"2026-12-09T07:32:43Z")
    def test_old_deferred_identity_remains_in_fixed_floor_reconciliation(self):
        from github_supervisor import historical_reconciliation_start,repository_intake
        from unittest.mock import patch
        a,inventory,verify=HistoricalPublicationBudgetTests().make_batch(7)
        with inventory as queried,verify:
            first=repository_intake(a,historical_reconciliation_start(),write=True)
            second=repository_intake(a,historical_reconciliation_start(),write=True)
            third=repository_intake(a,historical_reconciliation_start(),write=False)
        self.assertEqual([x.args[1] for x in queried.call_args_list],["2026-12-09T07:32:43Z"]*3)
        self.assertEqual([e["id"] for e in first["deferred"]],[1005,1006])
        self.assertEqual(second["published"],2)
        self.assertFalse(third["automatic_expiry"])
        self.assertEqual(third["reconciliation_since"],"2026-12-09T07:32:43Z")
        self.assertFalse(third["window_delivery_guaranteed"])

class RateEfficiencyTests(unittest.TestCase):
    def test_budget_reserves_priority_headroom_and_caps(self):
        from github_supervisor import RequestBudget,QuotaDeferred
        from concurrent.futures import ThreadPoolExecutor
        b=RequestBudget({"limit":5000,"remaining":5000,"reset":1797232893})
        def one(_):
            try:b.claim("routine");return True
            except QuotaDeferred:return False
        with ThreadPoolExecutor(max_workers=12) as pool:
            self.assertEqual(sum(pool.map(one,range(180))),96)
        self.assertEqual(b.snapshot()["requests"]["routine"],96)
        b.observe({"X-RateLimit-Remaining":"4500"})
        b.observe({"X-RateLimit-Remaining":"4999"})
        with self.assertRaises(QuotaDeferred):b.claim("historical")
        c=RequestBudget({"limit":1000,"remaining":650,"reset":1797232893})
        with self.assertRaises(QuotaDeferred):c.claim("routine")
        d=RequestBudget({"limit":5000,"remaining":5000,"reset":1797232893})
        for _ in range(32):d.claim("historical")
        with self.assertRaises(QuotaDeferred):d.claim("historical")
    def test_historical_batch_reduces_verification_calls_without_dropping_identities(self):
        from github_supervisor import repository_intake
        a,inventory,verify=HistoricalPublicationBudgetTests().make_batch(134)
        with inventory,verify as verify_mock:
            r=repository_intake(a,"2026-12-09T00:00:00Z",max_verifications=12)
            self.assertEqual(verify_mock.call_count,12)
        self.assertEqual(len(r["new_receipts"]),12)
        self.assertEqual(len(r["unexamined"]),122)
        self.assertEqual([x["id"] for x in r["unexamined"]],list(range(1012,1134)))
        self.assertEqual(r["published"],0)
        self.assertFalse(r["automatic_expiry"])
    def test_persisted_cache_reuses_only_exact_historical_identity(self):
        # Test the existing CAS protocol with a local fixture; this is not
        # live credential/persistence qualification.
        import copy,sys
        from github_supervisor import HistoricalReceiptCache,repository_intake
        from unittest.mock import patch
        from types import SimpleNamespace
        class Conflict(RuntimeError):pass
        class Store:
            def __init__(self):self.state={"revision":7};self.blob="one"
            def load(self):return copy.deepcopy(self.state),self.blob
            def save(self,old,blob,new):
                if blob!=self.blob:raise Conflict()
                self.state=copy.deepcopy(new);self.blob="two"
        a=RepositoryIntakeTests().make_api();store=Store()
        with patch.dict(sys.modules,{"ledger":SimpleNamespace(Conflict=Conflict)}):
            first=repository_intake(a,"2026-12-09T00:00:00Z",cache=HistoricalReceiptCache(store))
            self.assertEqual(first["verification_attempts"],1)
            self.assertEqual(store.state["revision"],8)
            again=repository_intake(a,"2026-12-09T00:00:00Z",cache=HistoricalReceiptCache(store))
            self.assertEqual((again["verification_attempts"],again["cache_hits"]),(0,1))
            changed=dict(a.run,run_attempt=2)
            self.assertIsNone(HistoricalReceiptCache(store).lookup(changed))
            changed=dict(a.run,workflow_id=99)
            self.assertIsNone(HistoricalReceiptCache(store).lookup(changed))
            # Cache must not authorize publication after live evidence fails.
            a.jobs=[]
            blocked=repository_intake(a,"2026-12-09T00:00:00Z",write=True,cache=HistoricalReceiptCache(store))
            self.assertEqual(blocked["unverified"],[123]);self.assertEqual(blocked["published"],0)
            self.assertEqual(a.comments,[])

class BoundedEvidenceTests(unittest.TestCase):
    def test_shared_entrypoint_enforces_existing_limit(self):
        from github_supervisor import bounded_repository_intake,RequestBudget
        a,inventory,verify=HistoricalPublicationBudgetTests().make_batch(134)
        with self.assertRaises(ValueError):
            bounded_repository_intake(a,"2026-12-09T00:00:00Z")
        a.budget=RequestBudget({"limit":5000,"remaining":5000,"reset":1})
        with inventory,verify as call:
            r=bounded_repository_intake(a,"2026-12-09T00:00:00Z")
            self.assertEqual(call.call_count,12)
        self.assertEqual(a.category,"historical")
        self.assertEqual((len(r["new_receipts"]),len(r["unexamined"]),r["published"]),(12,122,0))

    def test_metered_transport_and_secondary_denial_fail_closed(self):
        from github_supervisor import API,QuotaDeferred
        from unittest.mock import patch,MagicMock
        from urllib.error import HTTPError
        from email.message import Message
        import json
        h=Message()
        for k,v in {"X-RateLimit-Limit":"5000","X-RateLimit-Remaining":"4999","X-RateLimit-Used":"1","X-RateLimit-Reset":"123456"}.items():h[k]=v
        def response(raw,headers):
            a=MagicMock();a.__enter__.return_value=a;a.status=200;a.headers=headers;a.read.return_value=json.dumps(raw).encode();return a
        admission=response({"resources":{"core":{"limit":5000,"remaining":5000,"reset":123456,"used":0}}},h)
        success=response({},h)
        denied=Message();denied["X-RateLimit-Remaining"]="4998";denied["Retry-After"]="60"
        with patch("github_supervisor.build_opener") as opener:
            opener.return_value.open.side_effect=[admission,success,HTTPError("https://api.github.com",403,"Forbidden",denied,None)]
            a=API("fixture",budgeted=True)
            a.category="historical"
            a.call("GET","/actions/runs/123/attempts/1")
            with self.assertRaises(QuotaDeferred):a.call("GET","/actions/runs/123/attempts/1/jobs")
            with self.assertRaises(RuntimeError):a.call("GET","/actions/runs/124/attempts/1")
            data=a.telemetry()
            self.assertEqual(data["totalTransportAttempts"],3)
            self.assertEqual(data["transportAttempts"],{"quota":1,"historical:attempt":1,"historical:attemptJobs":1})
            self.assertEqual(data["lastHeaders"]["Retry-After"],60)
            self.assertEqual(data["firstHeaders"]["X-RateLimit-Used"],1)
            self.assertEqual(opener.return_value.open.call_count,3)

    def test_quota_floor_and_missing_headers_fail_closed(self):
        from github_supervisor import API,RequestBudget,QuotaDeferred
        a=API("fixture")
        for headers in ({},{"X-RateLimit-Remaining":"255"}):
            with self.assertRaises(QuotaDeferred):a.enforce_response_buffer(headers)
        b=RequestBudget({"limit":300,"remaining":256,"reset":1})
        with self.assertRaises(QuotaDeferred):b.claim("routine")
        self.assertEqual(API.safe_headers({"Authorization":"secret","Retry-After":"bad","X-RateLimit-Used":"12"}),{"X-RateLimit-Limit":None,"X-RateLimit-Remaining":None,"X-RateLimit-Used":12,"X-RateLimit-Reset":None,"Retry-After":None})

class PersistentReconciliationTests(unittest.TestCase):
    def test_successive_batches_use_same_durable_cache_without_reverification(self):
        import copy,sys
        from types import SimpleNamespace
        from unittest.mock import patch
        from github_supervisor import persistent_historical_reconciliation,RequestBudget
        class Conflict(RuntimeError):pass
        class Store:
            def __init__(self):self.state={"revision":7};self.blob="7";self.writes=0
            def load(self):return copy.deepcopy(self.state),self.blob
            def save(self,old,blob,new):
                if blob!=self.blob:raise Conflict()
                self.state=copy.deepcopy(new);self.blob=str(new["revision"]);self.writes+=1
        api,inventory,verify=HistoricalPublicationBudgetTests().make_batch(25)
        api.budget=RequestBudget({"limit":5000,"remaining":5000,"reset":1})
        store=Store();since="2026-12-09T00:00:00Z"
        with patch.dict(sys.modules,{"ledger":SimpleNamespace(Conflict=Conflict)}),inventory,verify as check:
            results=[persistent_historical_reconciliation(api,since,store) for _ in range(3)]
            self.assertEqual(check.call_count,25)
        self.assertEqual([x["verification_attempts"] for x in results],[12,12,1])
        self.assertEqual([x["cache_hits"] for x in results],[0,12,24])
        self.assertEqual([len(x["unexamined"]) for x in results],[13,1,0])
        self.assertEqual(store.writes,3)
        self.assertEqual(len(store.state["historicalReceiptCacheV1"]),25)
        self.assertEqual(api.comments,[])
    def test_cache_job_gate_blocks_before_credential_access(self):
        from github_supervisor import cache_job
        from unittest.mock import patch
        env={"GITHUB_REPOSITORY":"jbmeadows26/Model-Gateway","GITHUB_EVENT_NAME":"schedule","EG94_STATE_MIGRATION_READY":"false",
             "EG94_HISTORICAL_CACHE_APPROVED":"true","EG94_HOSTED_INFERENCE_APPROVED":"false"}
        with patch.dict("os.environ",env,clear=True),patch("github_supervisor.API") as api:
            with self.assertRaises(ValueError):cache_job()
            api.assert_not_called()
