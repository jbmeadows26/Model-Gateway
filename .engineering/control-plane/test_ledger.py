import copy
import unittest
from ledger import claim, fail, expire, plan, GitHubStore, Conflict, LEASE_SECONDS

HEAD = "a"*40
def state():
    return {"schema":1,"revision":0,"tasks":[
        {"id":"a","priority":1,"attempts":0,"state":"ready","dependencies":[]},
        {"id":"b","priority":0,"attempts":0,"state":"ready","dependencies":["a"]}],"lease":None}

class LedgerTests(unittest.TestCase):
    def test_claim_and_busy(self):
        s=state()
        self.assertEqual(plan(s,0),{"action":"claimable","task":"a"})
        t=claim(s,"dev",HEAD,0)
        self.assertEqual(t["revision"],1)
        self.assertEqual(s["revision"],0)
        self.assertEqual(plan(t,1)["action"],"busy")
        with self.assertRaises(ValueError):
            claim(t,"other",HEAD,1)
    def test_stale_expiry(self):
        t=claim(state(),"dev",HEAD,0)
        with self.assertRaises(ValueError):
            fail(t,"dev","wrong",HEAD,1)
        with self.assertRaises(ValueError):
            expire(t,1)
        self.assertEqual(plan(t,LEASE_SECONDS)["action"],"audit_expired")
        self.assertEqual(expire(t,LEASE_SECONDS)["tasks"][0]["state"],"audit")
    def test_bounded_retry(self):
        a=claim(state(),"dev",HEAD,0)
        b=claim(fail(a,"dev",a["lease"]["nonce"],HEAD,1),"dev",HEAD,2)
        self.assertNotEqual(a["lease"]["nonce"],b["lease"]["nonce"])
        self.assertEqual(fail(b,"dev",b["lease"]["nonce"],HEAD,3)["tasks"][0]["state"],"audit")
    def test_cas_conflict(self):
        class Fake(GitHubStore):
            def __init__(self): self.sha="b"*40
            def request(self,method,url,body=None):
                if body["sha"] != self.sha: raise Conflict("stale")
                self.sha="c"*40
        store=Fake()
        s=state()
        a=claim(s,"a",HEAD,0)
        b=claim(s,"b",HEAD,0)
        store.save(s,"b"*40,a)
        with self.assertRaises(Conflict):
            store.save(s,"b"*40,b)
    def test_invalid_dependency_and_revision(self):
        s=state()
        s["tasks"][1]["dependencies"]=["missing"]
        with self.assertRaises(ValueError):
            plan(s,0)
        with self.assertRaises(ValueError):
            GitHubStore("fixture").save(state(),"b"*40,state())
