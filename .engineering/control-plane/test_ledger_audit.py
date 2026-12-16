import unittest
from ledger import validate,plan
class LedgerAuditTests(unittest.TestCase):
    def test_multi_node_cycle_rejected(self):
        s={"schema":1,"revision":0,"lease":None,"tasks":[{"id":"a","priority":0,"state":"ready","attempts":0,"dependencies":["b"]},{"id":"b","priority":0,"state":"ready","attempts":0,"dependencies":["a"]}]}
        with self.assertRaisesRegex(ValueError,"cyclic"): plan(s,0)
        s["tasks"][1]["dependencies"]=[]
        self.assertEqual(plan(s,0)["task"],"b")
    def test_malformed_records_fail_closed(self):
        for tasks in ([None],[{"id":"a","priority":0,"state":"ready","attempts":0,"dependencies":[[]]}]):
            with self.subTest(tasks=tasks),self.assertRaises(ValueError):
                validate({"schema":1,"revision":0,"lease":None,"tasks":tasks})
        with self.assertRaises(ValueError): validate(None)
