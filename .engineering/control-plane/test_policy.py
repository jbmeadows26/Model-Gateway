import unittest
from queue import Task, select, claim, failure, verify
from probe import MODEL, Blocked, validate_catalog, request_body, validate_result

HEAD = "a" * 40

class QueueTests(unittest.TestCase):
    def test_dependencies_and_order(self):
        a = Task("a", 5)
        b = Task("b", 0, ("a",))
        self.assertEqual(select([b,a]), a)
        self.assertEqual(select([b,Task("a",state="verified")]), b)
        self.assertIsNone(select([Task("c", dependencies=("missing",))]))
    def test_serial_and_duplicate(self):
        t = claim(Task("a"), "dev", HEAD)
        self.assertIsNone(select([t,Task("b")]))
        with self.assertRaises(ValueError):
            select([Task("a"),Task("a")])
    def test_retry_audit(self):
        t = claim(Task("a"), "dev", HEAD)
        with self.assertRaises(ValueError):
            failure(t,"other",HEAD)
        t = claim(failure(t,"dev",HEAD),"dev",HEAD)
        self.assertEqual(failure(t,"dev",HEAD).state,"audit")
    def test_review_gate(self):
        t = claim(Task("a"), "dev", HEAD)
        evidence = dict(reviewer="qa", reviewed_head=HEAD, ci_head=HEAD,
                        ci_pass=True, review_pass=True, real_evidence=True, evidence_id="run-1")
        self.assertEqual(verify(t,"dev",HEAD,**evidence).state,"verified")
        for k,v in [("reviewer","dev"),("ci_head","b"*40),("ci_pass",False),
                    ("review_pass",False),("real_evidence",False),("evidence_id","")]:
            with self.assertRaises(ValueError):
                verify(t,"dev",HEAD,**(evidence | {k:v}))

class ProbeTests(unittest.TestCase):
    def test_catalog(self):
        validate_catalog({"data":[{"id":MODEL,"pricing":{"prompt":"0","completion":"0"}}]})
        for pricing in [{"prompt":"0"},{"prompt":"0","completion":"0.01"},
                        {"prompt":"0","completion":"0","request":"1"}]:
            with self.assertRaises(Blocked):
                validate_catalog({"data":[{"id":MODEL,"pricing":pricing}]})
    def test_request(self):
        body = request_body("nonce")
        self.assertEqual(body["model"],MODEL)
        self.assertFalse(body["provider"]["allow_fallbacks"])
        self.assertEqual(set(body["provider"]["max_price"].values()),{0})
        self.assertNotIn("tools",body)
    def test_response(self):
        good = {"model":MODEL,"id":"test-only","usage":{"cost":0,"completion_tokens":3},
                "choices":[{"finish_reason":"stop","message":{"content":"nonce"}}]}
        self.assertEqual(validate_result(good,"nonce")["cost"],0)
        for patch in [{"model":"paid/model"},{"usage":{"completion_tokens":3}},
                      {"usage":{"cost":0.1,"completion_tokens":3}},
                      {"choices":[]},{"id":""}]:
            with self.assertRaises(Blocked):
                validate_result(good | patch,"nonce")

if __name__ == "__main__":
    unittest.main()
