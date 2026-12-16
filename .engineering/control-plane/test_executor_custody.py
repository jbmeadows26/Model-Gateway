import copy
import datetime as dt
import json
import subprocess
import time
import unittest
from unittest.mock import patch
import executor_custody as c

HEAD = "a"*40
A = {"mode": "sentinel", "head": HEAD}
NOW = 1797310000
def full_auth():
    return {"version": 2, "mode": "app-identity-only", "head": HEAD,
            "ci_run": 42, "qa_run": 51, "qa_job": 53, "qa_digest": "b"*64,
            "owner_comment": 52, "owner_sha256": "c"*64, "expires": NOW+600}
def env(actor=c.BOT):
    return {"GITHUB_REPOSITORY": c.REPO, "GITHUB_REPOSITORY_ID": str(c.REPO_ID),
            "GITHUB_REF": c.REF, "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GITHUB_RUN_ATTEMPT": "1", "GITHUB_ACTOR": actor,
            "GITHUB_TRIGGERING_ACTOR": actor,
            "GITHUB_WORKFLOW_REF": c.REPO+"/"+c.WORKFLOW+"@"+c.REF,
            "GITHUB_WORKFLOW_SHA": HEAD, "GITHUB_SHA": HEAD, "GITHUB_RUN_ID": "123"}
def run(actor=c.BOT):
    return {"head_sha":HEAD,"head_branch":c.BRANCH,
            "repository":{"id":c.REPO_ID},"head_repository":{"id":c.REPO_ID},
            "event":"workflow_dispatch","path":c.WORKFLOW+"@"+c.REF,
            "run_attempt":1,"actor":{"login":actor},"triggering_actor":{"login":actor},
            "status":"completed","conclusion":"success"}
def protected():
    return {"name":c.ENV,"id":4,"can_admins_bypass":False,
            "protection_rules":[{"type":"required_reviewers","prevent_self_review":True,
                                 "reviewers":[{"type":"User","reviewer":{"id":c.OWNER_ID}}]}],
            "deployment_branch_policy":{"protected_branches":False,"custom_branch_policies":True}}
def policies():
    return {"total_count":1,"branch_policies":[{"name":c.BRANCH,"type":"branch"}]}
def app():
    return {"id":c.APP_ID,"slug":c.APP,"permissions":{"actions":"write","metadata":"read"}}
def install():
    return {"id":11,"app_id":c.APP_ID,"account":{"id":c.OWNER_ID},
            "repository_selection":"selected","suspended_at":None,
            "permissions":{"actions":"write","metadata":"read"}}
def approval():
    return [{"state":"approved","environments":[{"id":4,"name":c.ENV}],
             "user":{"id":c.OWNER_ID}}]

class Tests(unittest.TestCase):
    def test_context(self):
        self.assertEqual(c.run_context(env(),c.BOT),(HEAD,123))
        for key,value in {"GITHUB_ACTOR":c.OWNER,"GITHUB_TRIGGERING_ACTOR":c.OWNER,
                          "GITHUB_REF":"refs/heads/main","GITHUB_RUN_ATTEMPT":"2",
                          "GITHUB_WORKFLOW_SHA":"b"*40,"GITHUB_REPOSITORY_ID":"1",
                          "GITHUB_EVENT_NAME":"push"}.items():
            bad=env();bad[key]=value
            with self.subTest(key=key),self.assertRaises(c.Denied):
                c.run_context(bad,c.BOT)
    def test_server_run(self):
        c.verify_run(run(),HEAD,c.BRANCH,"workflow_dispatch",c.WORKFLOW,c.BOT,True)
        for key,value in {"head_sha":"b"*40,"head_branch":"main",
                          "run_attempt":True,"event":"push","conclusion":"failure",
                          "triggering_actor":{"login":c.OWNER},
                          "head_repository":{"id":1}}.items():
            bad=run();bad[key]=value
            with self.subTest(key=key),self.assertRaises(c.Denied):
                c.verify_run(bad,HEAD,c.BRANCH,"workflow_dispatch",c.WORKFLOW,c.BOT,True)
    def test_recovery_development_branch_is_exact_and_old_evidence_denied(self):
        from types import SimpleNamespace
        good=run(c.OWNER)
        good.update(head_branch=c.DEVELOPMENT_BRANCH,event="pull_request",path=c.SECURITY)
        jobs=[{"name":name,"conclusion":"success"} for name in sorted(c.JOBS)]
        def fetch(path):
            if path=="/actions/runs/42": return good
            if path=="/actions/runs/42/attempts/1/jobs?per_page=100":
                return {"total_count":len(jobs),"jobs":jobs}
            raise AssertionError(path)
        fake=SimpleNamespace(get=fetch)
        self.assertEqual(c.security_evidence(fake,HEAD,42),42)
        for foreign in ("engineering/control-plane","engineering/recovery-pem-clean","main",c.INDEPENDENT_REVIEWER_BRANCH):
            good["head_branch"]=foreign
            with self.subTest(branch=foreign),self.assertRaisesRegex(c.Denied,"foreign or replayed workflow run"):
                c.security_evidence(fake,HEAD,42)
        good["head_branch"]=c.DEVELOPMENT_BRANCH
        self.assertEqual(c.claim_producer({"mode":"provenance-test"},"request")[0],c.DEVELOPMENT_BRANCH)
        self.assertEqual(c.claim_producer({"mode":"sentinel"},"request")[0],c.BRANCH)
    def test_authorization(self):
        self.assertEqual(c.authorization("",HEAD,NOW),A)
        self.assertEqual(c.authorization(json.dumps(full_auth()),HEAD,NOW),full_auth())
        for key,value in {"version":True,"head":"b"*40,"expires":NOW,
                          "mode":"production","ci_run":True,"qa_job":False,
                          "qa_digest":"wrong"}.items():
            bad=full_auth();bad[key]=value
            with self.subTest(key=key),self.assertRaises(c.Denied):
                c.authorization(json.dumps(bad),HEAD,NOW)
        with self.assertRaises(c.Denied):
            c.strict_json('{"a":1,"a":2}')
    def test_claim_logical_identity(self):
        first=full_auth();other=full_auth();other["expires"]+=1
        self.assertEqual(c.claim_name(first,"request"),c.claim_name(other,"request"))
        self.assertNotEqual(c.record(first,"request",42,123),c.record(other,"request",42,123))
        self.assertNotEqual(c.claim_name(first,"request"),c.claim_name(A,"request"))
        with self.assertRaises(c.Denied):
            c.record(A,"request",True,123)
        with self.assertRaises(c.Denied):
            c.claim_name(A,"production")
    def test_environment(self):
        self.assertEqual(c.verify_environment_data(protected(),policies()),4)
        for key,value in {"can_admins_bypass":True,"deployment_branch_policy":{},"name":"other"}.items():
            bad=protected();bad[key]=value
            with self.subTest(key=key),self.assertRaises(c.Denied):
                c.verify_environment_data(bad,policies())
        bad=protected();bad["protection_rules"][0]["prevent_self_review"]=False
        with self.assertRaises(c.Denied):
            c.verify_environment_data(bad,policies())
        bad=policies();bad["branch_policies"][0]["name"]="*"
        with self.assertRaises(c.Denied):
            c.verify_environment_data(protected(),bad)
    def test_approval(self):
        c.verify_approval(approval(),4)
        for bad in ([],approval()+approval(),[dict(approval()[0],state="rejected")],
                    [dict(approval()[0],user={"id":1})]):
            with self.subTest(bad=bad),self.assertRaises(c.Denied):
                c.verify_approval(bad,4)
    def test_app_scope(self):
        c.verify_app(app(),install())
        for key,value in {"id":1,"slug":"other",
                          "permissions":{"actions":"write","metadata":"read","contents":"write"}}.items():
            bad=app();bad[key]=value
            with self.subTest(key=key),self.assertRaises(c.Denied):
                c.verify_app(bad,install())
        bad=install();bad["repository_selection"]="all"
        with self.assertRaises(c.Denied):
            c.verify_app(app(),bad)
    def test_repository_scope(self):
        good={"total_count":1,"repositories":[{"id":c.REPO_ID,"full_name":c.REPO,"private":False}]}
        c.verify_repositories(good)
        bad=copy.deepcopy(good);bad["total_count"]=2
        with self.assertRaises(c.Denied):
            c.verify_repositories(bad)
    def test_dispatch_fixed_and_response(self):
        class Fake:
            def call(self,method,path,payload,expected):
                self.args=(method,path,payload,expected)
                return 200,{"workflow_run_id":99}
        f=Fake();self.assertEqual(c.dispatch(f),99)
        self.assertEqual(f.args,("POST",c.PREFIX+"/actions/workflows/eg94-github-supervisor.yml/dispatches",
                                 {"ref":c.BRANCH,"return_run_details":True},(200,)))
    def test_token_revocation_on_denial(self):
        now=dt.datetime.now(dt.timezone.utc)
        class Issuer:
            def call(self,method,path,payload,expected):
                return 201,{"token":"synthetic","permissions":{"actions":"write","metadata":"read"},
                            "expires_at":(now+dt.timedelta(minutes=5)).isoformat()}
        class Fake:
            def __init__(self): self.revoked=False
            def call(self,method,path,**kw):
                if method=="DELETE":
                    self.revoked=True
                    return 204,None
                return 200,{"total_count":2,"repositories":[]}
        fake=Fake()
        with patch.object(c,"API",return_value=fake):
            with self.assertRaises(c.Denied):
                c.token_operation(Issuer(),11,"write",lambda _:self.fail("dispatch on wrong scope"))
        self.assertTrue(fake.revoked)
    def test_app_pem_rejects_missing_filename_and_incomplete_value(self):
        key=subprocess.run(["/usr/bin/openssl","genpkey","-algorithm","RSA",
                            "-pkeyopt","rsa_keygen_bits:2048"],stdout=subprocess.PIPE,
                           stderr=subprocess.DEVNULL,check=True).stdout.decode()
        lines=key.splitlines()
        for value in ("",None,"elephant-gateway-executor.pem","file:///key.pem",
                      "\n".join([lines[0],lines[1][:4],lines[-1]]),
                      "\n".join(lines[:-1]+[lines[-1].replace("PRIVATE KEY","RSA PRIVATE KEY")])):
            with self.assertRaises(c.Denied):
                c.normalized_app_pem(value)

    def test_app_pem_normalizes_mobile_line_endings_and_denies_invalid_rsa(self):
        key=subprocess.run(["/usr/bin/openssl","genpkey","-algorithm","RSA",
                            "-pkeyopt","rsa_keygen_bits:2048"],stdout=subprocess.PIPE,
                           stderr=subprocess.DEVNULL,check=True).stdout.decode()
        self.assertEqual(c.normalized_app_pem(" \r\n"+key.replace("\n","\r\n")+"\r\n"),key)
        self.assertEqual(len(c.app_jwt(key.replace("\n","\r\n"),NOW).split(".")),3)
        lines=key.splitlines()
        malformed="\n".join([lines[0],"A"*512,lines[-1]])
        with self.assertRaisesRegex(c.Denied,"RSA parse/integrity"):
            c.app_jwt(malformed,NOW)

    def test_real_offline_jwt_signing(self):
        key=subprocess.run(["/usr/bin/openssl","genpkey","-algorithm","RSA",
                            "-pkeyopt","rsa_keygen_bits:2048"],stdout=subprocess.PIPE,
                           stderr=subprocess.DEVNULL,check=True).stdout.decode()
        jwt=c.app_jwt(key,NOW)
        self.assertEqual(len(jwt.split(".")),3)
        import base64
        part=jwt.split(".")[1]
        payload=json.loads(base64.urlsafe_b64decode(part+"="*(-len(part)%4)))
        self.assertEqual(payload,{"iat":NOW-30,"exp":NOW+540,"iss":str(c.APP_ID)})
    def test_no_redirect(self):
        self.assertIsNone(c.NoRedirect().redirect_request(None,None,None,None,None,None))
    def test_provenance_no_owner_comment(self):
        a=full_auth()
        old=dict(a,qa_comment=51,qa_sha256="b"*64)
        with self.assertRaises(c.Denied):
            c.authorization(json.dumps(old),HEAD,NOW)
        with patch.object(c,"INDEPENDENT_REVIEWER_HEAD",None):
            with self.assertRaises(c.Denied):
                c.verify_review_records(None,a)
    def test_exact_receipt_authenticity(self):
        body={"record":{"run":123},"sha":"b"*40}
        item=c.receipt_payload("claim",HEAD,123,234,body)
        line="2026-12-15T18:00:00.123Z "+c.RECEIPT_PREFIX+c.canonical(item)
        self.assertEqual(c.parse_receipts(line),[item])
        self.assertEqual(c.parse_receipts("echo '"+line+"'"),[])
        self.assertEqual(c.parse_receipts(line+"\n"+line),[item,item])
        class API:
            def job_log(self,job):
                return line
        with patch.object(c,"exact_job",return_value=234):
            self.assertEqual(c.require_receipt(API(),"claim",HEAD,123,c.BRANCH,c.OWNER,
                                              "executor-authorize","exact step",body),234)
            with self.assertRaises(c.Denied):
                c.require_receipt(API(),"claim",HEAD,123,c.BRANCH,c.OWNER,
                                  "executor-authorize","exact step",dict(body,sha="c"*40))
    def test_producer_metadata_lag_never_confers_authority(self):
        class Fake:
            def __init__(self,status):
                self.status=status
            def get(self,path):
                if "/jobs?" not in path:
                    return dict(run(),id=123)
                return {"total_count":1,"jobs":[{"id":234,"name":"producer",
                        "run_id":123,"run_attempt":1,"head_sha":HEAD,
                        "status":self.status,"conclusion":None,"steps":[]}]}
        for status in ("queued","in_progress"):
            fake=Fake(status)
            self.assertEqual(c.exact_job(fake,123,HEAD,c.BRANCH,c.BOT,"producer","step",terminal=False),234)
            with self.assertRaises(c.Denied):
                c.exact_job(fake,123,HEAD,c.BRANCH,c.BOT,"producer","step")
        with self.assertRaises(c.Denied):
            c.exact_job(Fake("completed"),123,HEAD,c.BRANCH,c.BOT,"producer","step",terminal=False)
if __name__=="__main__":
    unittest.main()
