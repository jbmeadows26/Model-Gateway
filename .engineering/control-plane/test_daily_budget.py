import unittest
from daily_budget import reserve, LIMIT
HEAD="a"*40
DAY="2026-12-09"
def state(): return {"schema":1,"revision":0,"day":"","reservations":[]}
class BudgetReservationTests(unittest.TestCase):
    def test_cap_and_duplicate(self):
        a=reserve(state(),DAY,"1:1",HEAD,6)
        with self.assertRaises(ValueError): reserve(a,DAY,"1:1",HEAD,6)
        b=reserve(a,DAY,"2:1",HEAD,6)
        self.assertEqual(sum(x["count"] for x in b["reservations"]),LIMIT)
        with self.assertRaises(ValueError): reserve(b,DAY,"3:1",HEAD,1)
    def test_rollover(self):
        a=reserve(state(),DAY,"1:1",HEAD,6)
        b=reserve(a,"2026-12-10","2:1",HEAD,1)
        self.assertEqual(len(b["reservations"]),1)
        with self.assertRaises(ValueError): reserve(b,DAY,"3:1",HEAD,1)
    def test_attempt_is_separate_reservation(self):
        a=reserve(state(),DAY,"1:1",HEAD,6)
        b=reserve(a,DAY,"1:2",HEAD,6)
        self.assertEqual(b["revision"],2)
