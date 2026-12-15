import json
import unittest
import executor_independent_qa as q
import executor_custody as c
class Tests(unittest.TestCase):
    def test_request_cannot_supply_decision_or_source(self):
        value=dict(q.REHEARSAL)
        self.assertEqual(q.request(json.dumps(value)),value)
        for extra in ({"decision":"PASS"},{"source":"bad"},{"reviewer":"bad"}):
            with self.assertRaises(c.Denied):
                q.request(json.dumps(dict(value,**extra)))
    def test_readonly_rejects_write_before_transport(self):
        api=q.ReadOnly("synthetic")
        with self.assertRaises(c.Denied):
            api.call("POST",c.PREFIX+"/git/refs",{})
    def test_no_self_certification_and_exact_log(self):
        self.assertIs(q.independent_policy({},{},"a"*40),False)
        self.assertTrue(q.log_has("2026-12-15T18:30:27.8135810Z LIVE PASS: checked","LIVE PASS: checked"))
        self.assertFalse(q.log_has("echo 'LIVE PASS: checked'","LIVE PASS: checked"))
        self.assertFalse(q.log_has("2026-12-15T18:30:27.8135810Z LIVE PASS: checked\n2026-12-15T18:30:27.8135810Z LIVE PASS: checked","LIVE PASS: checked"))
if __name__=="__main__":unittest.main()
