import unittest
from termination import validate_termination

def evidence(n):
    return [{"id":str(i),"cost":0,"completion_tokens":2} for i in range(n)]

class TerminationTests(unittest.TestCase):
    def test_clean_exit(self):
        self.assertEqual(validate_termination(0,evidence(4),[]),"normal")
    def test_confirmed_budget_stop(self):
        self.assertEqual(validate_termination(1,evidence(6),["budget_exhausted"]),"budget_exhausted")
    def test_other_failure_not_accepted(self):
        for code,rows,events in [(1,evidence(6),[]),(0,evidence(6),["failure"]),
                                 (1,evidence(5),["budget_exhausted"]),(0,[],[]),
                                 (0,evidence(7),[]),(0,[evidence(1)[0]]*2,[])]:
            with self.subTest(code=code,events=events), self.assertRaises(RuntimeError):
                validate_termination(code,rows,events)
    def test_bad_cost(self):
        rows=evidence(6)
        rows[-1]["cost"]=1
        with self.assertRaises(RuntimeError):
            validate_termination(1,rows,["budget_exhausted"])
