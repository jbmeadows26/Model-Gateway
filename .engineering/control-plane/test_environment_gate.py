import unittest
from environment_gate import verify_environment
class Fake:
    def __init__(self,bypass,branch="engineering/control-plane",count=1):
        self.bypass=bypass;self.branch=branch;self.count=count
    def request(self,method,url):
        if url.endswith("per_page=100"):
            return {"total_count":self.count,"branch_policies":[{"name":self.branch,"type":"branch"}]}
        p={"name":"engineering-automation","deployment_branch_policy":{"custom_branch_policies":True,"protected_branches":False}}
        if self.bypass is not None: p["can_admins_bypass"]=self.bypass
        return p
class EnvironmentGateTests(unittest.TestCase):
    def test_exact_policy(self):
        self.assertTrue(verify_environment(Fake(False)))
    def test_enabled_or_unknown_admin_bypass_blocks(self):
        for value in (True,None,0,"false"):
            with self.subTest(value=value),self.assertRaisesRegex(ValueError,"administrator bypass"):
                verify_environment(Fake(value))
    def test_extra_or_wrong_branch_blocks(self):
        for x in (Fake(False,"main"),Fake(False,count=2)):
            with self.assertRaisesRegex(ValueError,"exclusive engineering branch"):
                verify_environment(x)
