"""No network: regress separate qualification and provider guards."""
import unittest
from unittest.mock import patch
from pathlib import Path
import state_qualification as q
import credential_gate

class QualificationPolicyTests(unittest.TestCase):
    def setUp(self):
        self.head="a"*40
        self.env={"GITHUB_REPOSITORY":"jbmeadows26/Model-Gateway","GITHUB_REF":"refs/heads/engineering/control-plane",
            "GITHUB_EVENT_NAME":"push","GITHUB_SHA":self.head,"EG94_STATE_QUALIFICATION_APPROVED":"true",
            "EG94_STATE_QUALIFICATION_HEAD":self.head,"GH_TOKEN":"product",
            "EG94_QUALIFICATION_READER":"reader","EG94_QUALIFICATION_WRITER":"writer"}
    def test_separate_exact_head_qualification_without_activation(self):
        self.assertEqual(q.guard(self.env),(self.head,["product","reader","writer"]))
        for key,value in (("EG94_STATE_QUALIFICATION_APPROVED",""),("EG94_STATE_QUALIFICATION_HEAD","b"*40),
                          ("EG94_STATE_MIGRATION_READY","true"),("EG94_HOSTED_INFERENCE_APPROVED","true"),
                          ("EG94_QUALIFICATION_WRITER","reader"),("GITHUB_EVENT_NAME","pull_request")):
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
                       "environment: engineering-state-qualification","contents: read","[eg94-state-qualify]"):
            self.assertIn(needle,j)
        self.assertNotIn("OPENROUTER_API_KEY",j)
        self.assertNotIn("contents: write",j)
