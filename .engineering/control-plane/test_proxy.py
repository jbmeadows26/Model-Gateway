import unittest
from free_proxy import ALIAS, MODEL, Budget, Blocked, sanitize, sse, MAX_CALLS

BODY = {"model":ALIAS,"messages":[{"role":"user","content":"test"}]}
CATALOG = {"data":[{"id":MODEL,"pricing":{"prompt":"0","completion":"0"}}]}
def response(cost=0):
    return {"id":"test-only","model":MODEL,"usage":{"cost":cost,"prompt_tokens":3,
            "completion_tokens":2,"total_tokens":5},"choices":[{"index":0,"finish_reason":"stop",
            "message":{"role":"assistant","content":"example"}}]}

class ProxyTests(unittest.TestCase):
    def test_override_rejected(self):
        with self.assertRaises(Blocked):
            sanitize(BODY | {"model":"paid/model"})
        p = sanitize(BODY | {"models":["paid/model"],"provider":{"allow_fallbacks":True},
                             "max_tokens":999999,"plugins":[{"id":"web"}],"stream":True})
        self.assertEqual(p["model"],MODEL)
        self.assertEqual(p["max_tokens"],4096)
        self.assertFalse(p["stream"])
        self.assertFalse(p["provider"]["allow_fallbacks"])
        self.assertEqual(set(p["provider"]["max_price"].values()),{0})
        self.assertNotIn("models",p)
        self.assertNotIn("plugins",p)
    def test_tools(self):
        tools = [{"type":"function","function":{"name":n}} for n in ("read","bash","webfetch")]
        self.assertEqual([t["function"]["name"] for t in sanitize(BODY | {"tools":tools})["tools"]],["read"])
    def test_budget(self):
        def upstream(path,*args):
            return CATALOG if path == "/models" else response()
        b = Budget("not-a-real-key",upstream)
        for _ in range(MAX_CALLS):
            self.assertIn(b"data: [DONE]",sse(b.complete(BODY)))
        with self.assertRaises(Blocked):
            b.complete(BODY)
        self.assertEqual(len(b.evidence),MAX_CALLS)
    def test_cost_fail_closed(self):
        def upstream(path,*args):
            return CATALOG if path == "/models" else response(0.01)
        b = Budget("not-a-real-key",upstream)
        for _ in range(2):
            with self.assertRaises(Blocked):
                b.complete(BODY)
        self.assertEqual(b.calls,1)
        self.assertEqual(b.evidence,[])

if __name__ == "__main__":
    unittest.main()
