"""New real defect: validate accepts a missing lease, but plan assumes it exists."""
import unittest
from ledger import validate, plan
class MissingLeaseRegression(unittest.TestCase):
    def test_missing_lease_is_rejected(self):
        s={"schema":1,"revision":0,"tasks":[]}
        with self.assertRaises(ValueError): validate(s)
        with self.assertRaises(ValueError): plan(s,0)
        self.assertEqual(plan(s|{"lease":None},0)["action"],"idle_or_blocked")
if __name__=="__main__": unittest.main()
