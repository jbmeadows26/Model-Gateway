import unittest
from ledger import authorize_request,URL,BRANCH,API_BASE,STATE_URLS

class ScopedTransportTests(unittest.TestCase):
    def test_exact_read_and_state_write(self):
        for u in STATE_URLS:
            authorize_request("GET",u+"?ref=engineering%2Fcontrol-plane-state",None)
            authorize_request("PUT",u,{"branch":BRANCH,"sha":"a"*40,"message":"EG94: valid state","content":"e30="})
        for p in ("/actions/runs/123","/actions/runs/123/jobs?filter=latest&per_page=100","/pulls/95","/pulls/95/reviews?per_page=100","/environments/engineering-automation","/environments/engineering-automation/deployment-branch-policies?per_page=100","/contents/.engineering/control-plane/ledger.py?ref="+"a"*40):
            authorize_request("GET",API_BASE+p,None)
    def test_scope_escape_rejected_before_network(self):
        good={"branch":BRANCH,"sha":"a"*40,"message":"EG94: state","content":"e30="}
        for method,url,body in [
            ("GET","https://example.com",None),
            ("GET",API_BASE+"/contents/README.md",None),
            ("GET",URL+"?ref=main",None),
            ("GET",API_BASE+"/actions/runs/123?extra=1",None),
            ("PUT",API_BASE+"/contents/README.md",good),
            ("PUT",URL,{**good,"branch":"main"}),
            ("PUT",URL,{**good,"sha":""}),
            ("PUT",URL,{**good,"committer":{}}),
            ("DELETE",URL,None),("POST",API_BASE+"/issues",{}),
        ]:
            with self.subTest(method=method,url=url),self.assertRaises(ValueError):
                authorize_request(method,url,body)
