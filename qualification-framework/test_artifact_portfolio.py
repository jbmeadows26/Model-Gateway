"""Contract fixtures, not inference."""
import unittest
import artifact_portfolio as p

class Portfolio(unittest.TestCase):
    def test_missing_adapter_remains_missing(self):
        registry={"candidates":{c["candidate"]:{} for c in p.CONTRACTS}|{"unknown":{}}}
        reports=[{"candidate":p.BGE["candidate"],"results":[{"engine":e,"state":"artifact-fixtures-verified"} for e in p.ENGINES]}]
        states={x["candidate"]:x["state"] for x in p.aggregate_inventory(registry,reports)}
        self.assertEqual(states["unknown"],"adapter-missing")
        self.assertEqual(states[p.BGE["candidate"]],"artifact-fixtures-verified")
        reports[0]["results"].pop()
        self.assertEqual(next(x["state"] for x in p.aggregate_inventory(registry,reports) if x["candidate"]==p.BGE["candidate"]),"blocked")
        self.assertEqual(next(x["state"] for x in p.aggregate_inventory(registry,reports*2) if x["candidate"]==p.BGE["candidate"]),"ambiguous")
    def test_registry_mismatch(self):
        with self.assertRaises(ValueError):
            p.aggregate_inventory({"candidates":{}},[])
