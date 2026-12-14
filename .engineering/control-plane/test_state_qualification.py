"""No network: regress separate qualification and provider guards."""
import unittest
from unittest.mock import patch
from pathlib import Path
import state_qualification as q
import credential_gate

class QualificationPolicyTests(unittest.TestCase):
    def setUp(self):
        self.head="a"*40
        self.env={"GITHUB_REPOSITORY":"jbmeadows26/Model-Gateway","GITHUB_REF":"refs/heads/qualification/state-credentials",
            "GITHUB_EVENT_NAME":"push","GITHUB_SHA":self.head,"EG94_STATE_QUALIFICATION_APPROVED":"true",
            "EG94_STATE_QUALIFICATION_HEAD":self.head,"GH_TOKEN":"product",
            "EG94_QUALIFICATION_READER":"reader","EG94_QUALIFICATION_WRITER":"writer",
            "EG94_STATE_MIGRATION_READY":"false","EG94_HOSTED_INFERENCE_APPROVED":"false"}
    def test_separate_exact_head_qualification_without_activation(self):
        self.assertEqual(q.guard(self.env),(self.head,["product","reader","writer"]))
        for key,value in (("EG94_STATE_QUALIFICATION_APPROVED",""),("EG94_STATE_QUALIFICATION_HEAD","b"*40),
                          ("EG94_STATE_MIGRATION_READY","true"),("EG94_HOSTED_INFERENCE_APPROVED","true"),
                          ("EG94_QUALIFICATION_WRITER","reader"),("GITHUB_EVENT_NAME","pull_request"),
                          ("GITHUB_REF","refs/heads/engineering/control-plane")):
            with self.subTest(key=key),self.assertRaises(ValueError):
                q.guard(dict(self.env,**{key:value}))
    def test_transport_rejects_product_valid_sha_and_live_state_writes(self):
        body=q.payload(q.LEGACY,"a"*40,b"fixture")
        with patch("state_qualification.build_opener") as opener:
            for url,p in ((q.PRODUCT+q.LOCK,body),(q.STATE+q.LOCK,body),
                          (q.STATE+"/contents/README.md",q.payload(q.DISPOSABLE,q.BAD_SHA,b"fixture"))):
                with self.assertRaises(ValueError): q.request("token","PUT",url,p)
            opener.assert_not_called()
    def test_denial_never_treats_conflict_or_validation_as_permission(self):
        for status in (200,201,401,409,422,429,500):
            with self.subTest(status=status),self.assertRaises(ValueError):
                q.expect(lambda *args:(status,None),"token","PUT",q.STATE+q.LOCK,{403,404},{})
    def test_hosted_credential_gate_denies_before_network(self):
        with patch.dict("os.environ",{"OPENROUTER_API_KEY":"fixture"},clear=True),patch("credential_gate.request") as call:
            with self.assertRaises(SystemExit): credential_gate.main()
            call.assert_not_called()
    def test_actual_workflow_guards_all_hosted_paths_and_separate_qualification(self):
        workflow=(Path(__file__).resolve().parents[2]/".github/workflows/eg94-control-plane.yml").read_text()
        def job(name):
            lines=workflow.splitlines();start=lines.index("  "+name+":")+1
            end=next((i for i in range(start,len(lines)) if lines[i].startswith("  ") and not lines[i].startswith("   ") and lines[i].endswith(":")),len(lines))
            return "\n".join(lines[start:end])
        for name in ("credential-positive","route-discovery","probe","coding-pilot","budget-reservation"):
            line=next(l for l in job(name).splitlines() if l.strip().startswith("if:"))
            self.assertIn("&& vars.EG94_HOSTED_INFERENCE_APPROVED == 'true'",line,name)
        j=job("state-credential-qualification")
        for needle in ("vars.EG94_STATE_QUALIFICATION_APPROVED == 'true'","vars.EG94_STATE_QUALIFICATION_HEAD == github.sha",
                       "vars.EG94_STATE_MIGRATION_READY != 'true'","vars.EG94_HOSTED_INFERENCE_APPROVED != 'true'",
                       "environment: engineering-state-qualification","contents: read",
                       "refs/heads/qualification/state-credentials","github.event.forced == false","github.event.deleted == false"):
            self.assertIn(needle,j)
        self.assertNotIn("OPENROUTER_API_KEY",j)
        self.assertNotIn("contents: write",j)

    def test_exact_current_pr_candidate_required_before_credential_access(self):
        p={"number":95,"state":"open","head":{"sha":self.head,"ref":"engineering/control-plane",
            "repo":{"full_name":"jbmeadows26/Model-Gateway"}}}
        from unittest.mock import Mock
        api=Mock(return_value=(200,p))
        q.verify_current_candidate(api,"product",self.head)
        api.assert_called_once_with("product","GET",q.PR,None)
        for changed in (dict(p,state="closed"),dict(p,number=96),dict(p,head=dict(p["head"],sha="b"*40)),
                        dict(p,head=dict(p["head"],repo={"full_name":"foreign/repo"}))):
            api=Mock(return_value=(200,changed))
            with self.assertRaises(ValueError):
                q.qualify(self.head,"product","reader","writer",api=api,quota=lambda *_:{"limit":5000,"remaining":5000,"reset":1})
            api.assert_called_once_with("product","GET",q.PR,None)

    def test_trigger_is_exact_nonforced_qualification_ref_update(self):
        event={"ref":"refs/heads/qualification/state-credentials","after":self.head,"forced":False,
            "deleted":False,"repository":{"full_name":"jbmeadows26/Model-Gateway"}}
        q.verify_trigger(event,self.head)
        for key,value in (("ref","refs/heads/engineering/control-plane"),("after","b"*40),
                          ("forced",True),("deleted",True),("repository",{"full_name":"foreign/repo"})):
            with self.assertRaises(ValueError):
                q.verify_trigger(dict(event,**{key:value}),self.head)

class ConcurrentQuotaTests(unittest.TestCase):
    def test_simultaneous_threads_and_real_conflict_shape(self):
        import threading
        gate=threading.Barrier(2,timeout=2)
        seen=[]
        lock=threading.Lock()
        def write(proposal):
            # Neither write can finish unless both worker calls overlap.
            gate.wait()
            with lock:
                seen.append((proposal,threading.get_ident()))
                return 200 if len(seen)==1 else 409
        self.assertEqual(sorted(q.compete(write,("a","b"))),[200,409])
        self.assertEqual(len({tid for _,tid in seen}),2)
        self.assertEqual({p for p,_ in seen},{"a","b"})

    def test_competing_write_failures_never_accepted(self):
        for statuses in ((200,200),(409,409),(200,422),(200,403),(200,429)):
            with self.subTest(statuses=statuses),self.assertRaises(ValueError):
                q.compete(lambda index:statuses[index],(0,1))

    def test_rate_limit_and_ambiguous_denial_never_count(self):
        import json
        h={"X-RateLimit-Remaining":"4000"}
        cases=[
            (403,{"X-RateLimit-Remaining":"0"},"API rate limit exceeded"),
            (403,h,"You have exceeded a secondary rate limit."),
            (403,dict(h,**{"Retry-After":"60"}),"Forbidden"),
            (429,h,"Too many requests"),
            (403,{},"Resource not accessible by integration"),
            (403,{"X-RateLimit-Remaining":"255"},"Forbidden"),
            (404,{},"Not Found"),
            (403,h,"unrecognized denial"),
            (404,h,"unknown"),
        ]
        for status,headers,message in cases:
            with self.subTest(status=status,message=message),self.assertRaises(ValueError):
                q.response_quota(status,headers,json.dumps({"message":message}).encode())
        self.assertEqual(q.response_quota(403,h,b'{"message":"Resource not accessible by integration"}'),4000)
        self.assertEqual(q.response_quota(404,h,b'{"message":"Not Found"}'),4000)
        self.assertEqual(q.response_quota(409,h,b'{"message":"Conflict"}'),4000)
        self.assertEqual(q.response_quota(200,h),4000)

    def test_per_credential_admission_stops_before_writes(self):
        from unittest.mock import Mock
        head="a"*40
        product={"number":95,"state":"open","head":{"sha":head,"ref":"engineering/control-plane","repo":{"full_name":"jbmeadows26/Model-Gateway"}}}
        env={"name":"engineering-state-qualification","can_admins_bypass":False,"deployment_branch_policy":{"custom_branch_policies":True,"protected_branches":False}}
        policies={"total_count":1,"branch_policies":[{"name":q.QUALIFICATION_BRANCH,"type":"branch"}]}
        for blocked in ("product","reader","writer"):
            api=Mock(side_effect=[(200,product),(200,env),(200,policies)])
            seen=[]
            def quota(token,role):
                seen.append(role)
                return {"limit":5000,"remaining":319 if role==blocked else 5000,"reset":1}
            with self.subTest(blocked=blocked),self.assertRaises(q.QuotaBlocked):
                q.qualify(head,"p","r","w",api=api,quota=quota)
            self.assertEqual(seen,["product","reader","writer"][:["product","reader","writer"].index(blocked)+1])
            self.assertTrue(all(x.args[1]=="GET" for x in api.call_args_list))
            self.assertEqual(api.call_count,0 if blocked=="product" else 3)

    def test_http_rate_denial_rejected_at_real_transport_boundary(self):
        import io
        from urllib.error import HTTPError
        from unittest.mock import patch
        from email.message import Message
        headers=Message()
        headers["X-RateLimit-Remaining"]="0"
        error=HTTPError(q.STATE+q.LOCK,403,"Forbidden",headers,io.BytesIO(b'{"message":"API rate limit exceeded"}'))
        with patch("state_qualification.build_opener") as opener:
            opener.return_value.open.side_effect=error
            with self.assertRaises(q.QuotaBlocked):
                q.expect(q.request,"synthetic","PUT",q.STATE+q.LOCK,{403,404},q.payload(q.DISPOSABLE,q.BAD_SHA,b"fixture"))
            opener.return_value.open.assert_called_once()

class ReadbackTests(unittest.TestCase):
    def setUp(self):
        import json
        self.old={"schema":1,"revision":9,"lease":None,"tasks":[{"id":"EG94-lock-qualification","priority":1,"attempts":1,"state":"audit","dependencies":[]}]}
        self.new=dict(self.old,revision=10,tasks=[dict(self.old["tasks"][0],state="ready",attempts=0)])
        self.before=self.pair(self.old);self.after=self.pair(self.new)
    def pair(self,state):
        raw=q.state_bytes(state);return q.blob_sha(raw),raw
    def obj(self,pair):
        import base64
        return 200,{"sha":pair[0],"encoding":"base64","content":base64.b64encode(pair[1]).decode()}
    def test_known_git_blob_hash(self):
        self.assertEqual(q.blob_sha(b""),"e69de29bb2d1d6434b8b29ae775ad8c2e48c5391")
    def test_exact_previous_may_lag_then_expected(self):
        from unittest.mock import Mock
        api=Mock(side_effect=[self.obj(self.before),self.obj(self.before),self.obj(self.after)])
        sleep=Mock()
        self.assertEqual(q.read_back(api,"reader",self.before,self.after,sleep=sleep),self.after)
        self.assertEqual(api.call_count,3)
        self.assertTrue(all(c.args[1]=="GET" for c in api.call_args_list))
        self.assertEqual([c.args for c in sleep.call_args_list],[(1,),(2,)])
    def test_stale_budget_exhausted_no_writes(self):
        from unittest.mock import Mock
        api=Mock(return_value=self.obj(self.before));sleep=Mock()
        with self.assertRaises(ValueError):q.read_back(api,"reader",self.before,self.after,sleep=sleep)
        self.assertEqual(api.call_count,4);self.assertEqual(sleep.call_count,3)
    def test_unexpected_state_and_corrupted_blob_fail_immediately(self):
        from unittest.mock import Mock
        wrong=self.pair(dict(self.new,revision=11))
        malformed=self.obj(self.after);malformed[1]["sha"]=self.before[0]
        for response in (self.obj(wrong),malformed,(403,None),(429,None)):
            api=Mock(return_value=response);sleep=Mock()
            with self.assertRaises(ValueError):q.read_back(api,"reader",self.before,self.after,sleep=sleep)
            api.assert_called_once();sleep.assert_not_called()
    def test_quota_abort_never_retried(self):
        from unittest.mock import Mock
        api=Mock(side_effect=q.QuotaBlocked("fixture"))
        sleep=Mock()
        with self.assertRaises(q.QuotaBlocked):q.read_back(api,"reader",self.before,self.after,sleep=sleep)
        api.assert_called_once();sleep.assert_not_called()
    def test_successful_write_requires_exact_response_blob_and_never_retries(self):
        from unittest.mock import Mock
        for response in ((200,{"content":{"sha":self.before[0]}}),(200,None)):
            api=Mock(return_value=response)
            with self.assertRaises(ValueError):q.write_once(api,"writer",self.before[0],self.new)
            api.assert_called_once()
        api=Mock(return_value=(200,{"content":{"sha":self.after[0]}}))
        self.assertEqual(q.write_once(api,"writer",self.before[0],self.new),(200,self.after))
        api.assert_called_once()
    def test_cache_adapter_actual_code_over_disposable_store_fixture(self):
        import base64,json
        current=self.after
        writes=[]
        def api(token,method,url,body=None):
            nonlocal current
            if method=="GET":
                self.assertIn(token,("reader","writer"))
                self.assertEqual(url,q.read_url(q.STATE,q.NAMES[-1],q.DISPOSABLE))
                return self.obj(current)
            self.assertEqual((token,method,url),("writer","PUT",q.STATE+q.LOCK))
            self.assertEqual((body["branch"],body["sha"]),(q.DISPOSABLE,current[0]))
            raw=base64.b64decode(body["content"]);current=(q.blob_sha(raw),raw)
            writes.append(json.loads(raw))
            return 200,{"content":{"sha":current[0]}}
        quota=lambda *_:{"limit":5000,"remaining":5000,"reset":1}
        final=q.qualify_cache(api,"reader","writer",quota,"a"*40,self.after)
        self.assertEqual(final,current)
        self.assertEqual(len(writes),2)
        self.assertIn("historicalReceiptCacheV1",writes[0])
        self.assertEqual(writes[1],dict(self.new,revision=12))
