"""Execute actual Stage4 module against bounded synthetic controls, not live parity."""
import copy
import io
import json
import threading
import unittest
import zipfile
import stage4_assignment as s
from ledger import Conflict

HEAD = "a"*40
CHALLENGE = "b"*64
NONCE = "c"*64
CONTRACT = b'{"fixture":true}'
NOW = 100
def fixture(role="multi-model", task="qualification-control"):
    a = {"role":role,"task":task,"sourceHead":HEAD,"checkoutHead":HEAD,"sourceBranch":"engineering/control-plane",
         "workflow":".github/workflows/eg94-parallel-qualification.yml","jobName":"stage4-producer",
         "steps":["Run role","Upload role evidence"],"contractSha256":s.digest(CONTRACT)}
    i = {"run":123,"job":456,"head":HEAD,"attempt":1}
    run = {"id":123,"run_attempt":1,"head_sha":HEAD,"head_branch":a["sourceBranch"],"event":"push",
           "path":a["workflow"],"repository":{"id":s.REPO_ID,"full_name":s.REPO},
           "head_repository":{"id":s.REPO_ID,"full_name":s.REPO},"status":"in_progress"}
    jobs = {"total_count":1,"jobs":[{"id":456,"run_id":123,"run_attempt":1,"head_sha":HEAD,
             "name":a["jobName"],"status":"completed","conclusion":"success",
             "steps":[{"name":name,"conclusion":"success"} for name in a["steps"]]}]}
    candidate = b'new synthetic candidate bytes'
    result = b'{"fixture":true,"authorization":"BLOCKED"}'
    env = {"schema":1,"assignmentKey":s.assignment(a),"assignmentSha256":s.digest(s.canonical(a)),
           "identity":i,"challenge":CHALLENGE,"candidateSha256":s.digest(candidate),
           "contractSha256":s.digest(CONTRACT),"resultSha256":s.digest(result)}
    buf = io.BytesIO()
    with zipfile.ZipFile(buf,"w") as z:
        for name,data in (("envelope.json",s.canonical(env)),("candidate.bin",candidate),
                          ("contract.json",CONTRACT),("result.json",result)):
            z.writestr(name,data)
    raw = buf.getvalue()
    art = {"id":789,"name":"stage4-"+s.assignment(a),"expired":False,"digest":"sha256:"+s.digest(raw),
           "workflow_run":{"id":123,"head_sha":HEAD,"head_branch":a["sourceBranch"],
                           "repository_id":s.REPO_ID,"head_repository_id":s.REPO_ID}}
    return a,i,dict(contract=CONTRACT,run=run,jobs=jobs,artifact=art,
                    listing={"total_count":1,"artifacts":[copy.deepcopy(art)]},artifact_id=789,
                    archive_sha=s.digest(raw),raw_zip=raw)
def initial():
    return {"schema":1,"revision":7,"lease":None,"tasks":[{"id":"EG94-lock-qualification",
             "state":"ready","priority":0,"attempts":1,"dependencies":[]}]}

class MockCAS:
    """Only a test double. A separate real GitHub CAS receipt is required."""
    def __init__(self):
        self.state=initial(); self.lock=threading.Lock(); self.barrier=threading.Barrier(2)
        self.first=2; self.conflicts=0
    def load(self):
        with self.lock:
            state=copy.deepcopy(self.state); rev=state["revision"]; wait=self.first>0
            if wait:self.first-=1
        if wait:self.barrier.wait(timeout=5)
        return state,rev
    def save(self,previous,blob,updated):
        with self.lock:
            if blob!=self.state["revision"]:
                self.conflicts+=1
                raise Conflict("stale simulated revision")
            assert updated["revision"]==previous["revision"]+1
            self.state=copy.deepcopy(updated)

class Stage4Tests(unittest.TestCase):
    def setUp(self):
        self.a,self.i,self.kw=fixture()
    def reserve(self,state=None,**override):
        args=dict(state=initial() if state is None else state,a=self.a,expected=self.i,
                  challenge=CHALLENGE,owner="owner",now=NOW,nonce=NONCE)
        return s.reserve(**dict(args,**override))
    def settle(self,state,**override):
        args=dict(state=state,a=self.a,expected=self.i,challenge=CHALLENGE,
                  owner="owner",nonce=NONCE,now=NOW+1,**self.kw)
        return s.settle(**dict(args,**override))
    def test_all_roles_enroll_synthetic_controls_never_parity(self):
        for role in sorted(s.ROLES):
            a,i,kw=fixture(role)
            r=s.enroll(a,i,CHALLENGE,**kw)
            self.assertEqual(r["status"],"awaiting_independent_approval")
            self.assertEqual(r["authorization"],"BLOCKED")
            self.assertEqual(r["parityCredit"],0)
    def test_new_bytes_not_historical_pins(self):
        r=s.enroll(self.a,self.i,CHALLENGE,**self.kw)
        self.assertEqual(r["candidateSha256"],s.digest(b'new synthetic candidate bytes'))
    def test_reservation_and_persisted_duplicate(self):
        state=self.reserve()
        self.assertIsNone(self.reserve(json.loads(json.dumps(state))))
        final=self.settle(state)
        self.assertEqual(final["revision"],9)
        self.assertIsNone(self.settle(json.loads(json.dumps(final))))
    def test_cross_run_replay_rejected(self):
        state=self.settle(self.reserve())
        for k,v in (("run",124),("job",457)):
            with self.subTest(field=k),self.assertRaises(ValueError):
                self.reserve(state,expected=dict(self.i,**{k:v}))
    def test_same_task_changed_contract_rejected(self):
        state=self.reserve()
        with self.assertRaises(ValueError):
            self.reserve(state,a=dict(self.a,contractSha256="d"*64))
    def test_stale_lease_nonce_and_expiry(self):
        state=self.reserve()
        for args in ({"nonce":"d"*64},{"owner":"foreign"},{"now":1000}):
            with self.subTest(args=args),self.assertRaises(ValueError):
                self.settle(state,**args)
        audited=s.expire_assignment(state,s.assignment(self.a),1000)
        self.assertEqual(audited["stage4Assignments"][s.assignment(self.a)]["status"],"audit")
        self.assertIsNone(self.reserve(audited))
        with self.assertRaises(ValueError):self.settle(audited)
    def test_concurrent_cas_duplicate(self):
        store=MockCAS();results=[];errors=[]
        def work():
            try:results.append(s.cas_apply(store,lambda state:self.reserve(state)))
            except Exception as exc:errors.append(str(exc))
        threads=[threading.Thread(target=work) for _ in range(2)]
        for t in threads:t.start()
        for t in threads:t.join(6)
        self.assertFalse(errors);self.assertEqual(sorted(results),[False,True])
        self.assertEqual(store.conflicts,1);self.assertEqual(store.state["revision"],8)
        self.assertEqual(len(s.entries(store.state)),1)
    def test_foreign_and_noninteger_identity(self):
        for k,v in (("run",1),("job",1),("head","e"*40),("attempt",True),("attempt",1.0)):
            with self.subTest(field=k,value=v),self.assertRaises(ValueError):
                s.enroll(self.a,dict(self.i,**{k:v}),CHALLENGE,**self.kw)
    def test_contract_challenge_archive_tamper(self):
        for k,v in (("contract",b'{}'),("raw_zip",self.kw["raw_zip"]+b'x'),
                    ("archive_sha","0"*64),("artifact_id",True)):
            with self.subTest(field=k),self.assertRaises(ValueError):
                s.enroll(self.a,self.i,CHALLENGE,**dict(self.kw,**{k:v}))
        with self.assertRaises(ValueError):s.enroll(self.a,self.i,"0"*64,**self.kw)
    def test_failed_job_and_foreign_artifact(self):
        for field,key,value in (("run","conclusion","failure"),("artifact","expired",True)):
            kw=copy.deepcopy(self.kw);kw[field][key]=value
            if field=="run":kw[field]["status"]="completed"
            with self.subTest(field=field),self.assertRaises(ValueError):
                s.enroll(self.a,self.i,CHALLENGE,**kw)
        kw=copy.deepcopy(self.kw);kw["jobs"]["jobs"][0]["conclusion"]="failure"
        with self.assertRaises(ValueError):s.enroll(self.a,self.i,CHALLENGE,**kw)
    def test_mixed_run_only_preserves_successful_producer_and_consumer(self):
        a=copy.deepcopy(self.a);a["jobName"]="stage4-multi-model"
        run=copy.deepcopy(self.kw["run"]);run.update(status="completed",conclusion="failure")
        jobs=copy.deepcopy(self.kw["jobs"]);jobs["jobs"][0]["name"]=a["jobName"]
        consumer=copy.deepcopy(jobs["jobs"][0]);consumer.update(id=457,name="stage4-authenticate (multi-model)",
            steps=[{"name":n,"conclusion":"success"} for n in ("Authenticate immutable role artifact from separate trusted runner","Upload authenticated role evidence")])
        unrelated=copy.deepcopy(jobs["jobs"][0]);unrelated.update(id=458,name="stage4-qa",conclusion="failure")
        jobs["jobs"] += [consumer,unrelated];jobs["total_count"]=3
        self.assertEqual(s.source_identity(a,self.i,run,jobs),self.i)
        for bad in ("failure","skipped"):
            consumer["conclusion"]=bad
            with self.assertRaises(ValueError):s.source_identity(a,self.i,run,jobs)
        consumer["conclusion"]="success";unrelated["conclusion"]="success"
        with self.assertRaises(ValueError):s.source_identity(a,self.i,run,jobs)
    def test_wrong_result_and_candidate_bytes_rejected_even_with_new_archive_hash(self):
        for member in ("candidate.bin","result.json"):
            with zipfile.ZipFile(io.BytesIO(self.kw["raw_zip"])) as z:
                parts={n:z.read(n) for n in z.namelist()}
            parts[member]+=b' '
            buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:
                for n,data in parts.items():z.writestr(n,data)
            kw=copy.deepcopy(self.kw);kw["raw_zip"]=buf.getvalue();kw["archive_sha"]=s.digest(kw["raw_zip"])
            kw["artifact"]["digest"]="sha256:"+kw["archive_sha"]
            kw["listing"]["artifacts"][0]["digest"]=kw["artifact"]["digest"]
            with self.subTest(member=member),self.assertRaises(ValueError):
                s.enroll(self.a,self.i,CHALLENGE,**kw)
class Stage4ReadApiTests(unittest.TestCase):
    def test_bounded_rate_limit_only(self):
        from stage4_role_flow import rate_limit_delay
        self.assertEqual(rate_limit_delay(403,{"Retry-After":"3"},100),3)
        self.assertEqual(rate_limit_delay(429,{"X-RateLimit-Remaining":"0","X-RateLimit-Reset":"103"},100),4)
        self.assertIsNone(rate_limit_delay(403,{},100))
        self.assertIsNone(rate_limit_delay(403,{"Retry-After":"60"},100))
        self.assertIsNone(rate_limit_delay(403,{"X-RateLimit-Remaining":"1","X-RateLimit-Reset":"103"},100))
        self.assertIsNone(rate_limit_delay(401,{"Retry-After":"1"},100))
        self.assertIsNone(rate_limit_delay(403,{"Retry-After":"invalid"},100))
        from stage4_role_flow import primary_rate_exhausted
        self.assertTrue(primary_rate_exhausted(403,{"X-RateLimit-Remaining":"0","X-RateLimit-Reset":"1900"}))
        self.assertFalse(primary_rate_exhausted(403,{}))
    def test_quota_gate_defers_once_without_repeated_reads(self):
        from stage4_role_flow import quota_gate
        from unittest.mock import Mock
        low={"limit":5000,"remaining":0,"reset":1600}
        high={"limit":5000,"remaining":4999,"reset":5200}
        read=Mock(side_effect=[low,high]);sleep=Mock()
        quota_gate(True,clock=lambda:100,sleep=sleep,read=read)
        sleep.assert_called_once_with(1502);self.assertEqual(read.call_count,2)
        read=Mock(return_value=low);sleep=Mock()
        with self.assertRaises(RuntimeError):quota_gate(False,clock=lambda:100,sleep=sleep,read=read)
        sleep.assert_not_called();read.assert_called_once()
        read=Mock(return_value=low);sleep=Mock()
        with self.assertRaises(RuntimeError):quota_gate(True,clock=lambda:100,sleep=sleep,read=read)
        sleep.assert_called_once();self.assertEqual(read.call_count,2)
        read=Mock(return_value={"limit":5000,"remaining":0,"reset":5000});sleep=Mock()
        with self.assertRaises(RuntimeError):quota_gate(True,clock=lambda:100,sleep=sleep,read=read)
        sleep.assert_not_called();read.assert_called_once()

if __name__=="__main__":unittest.main()
