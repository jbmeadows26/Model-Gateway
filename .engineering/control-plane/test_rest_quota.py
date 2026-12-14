"""Cross-client CAS and accounting tests, synthetic store only."""
import copy
import unittest
from ledger import Conflict
from github_supervisor import RequestBudget,QuotaDeferred
from rest_quota import Coordinator,ReservationDeferred,reserve,settle,attribution,FIELD

HEAD="a"*40
def core(remaining=5000,reset=123):return {"limit":5000,"remaining":remaining,"reset":reset}
class Store:
    def __init__(self):
        self.state={"schema":1,"revision":0,"lease":None,"tasks":[]}
        self.contend=False
    def load(self):return copy.deepcopy(self.state),str(self.state["revision"])
    def save(self,prior,sha,updated):
        if self.contend:
            self.contend=False
            self.state,_=reserve(self.state,"99:1:other","qa",HEAD,"historical",core())
            raise Conflict("concurrent grant")
        if sha!=str(self.state["revision"]):raise Conflict("stale")
        self.state=copy.deepcopy(updated)

class SharedQuotaTests(unittest.TestCase):
    def test_five_roles_share_available_reserve_and_attribution(self):
        store=Store();roles=("release","device","multimodal","multi-model","qa")
        for i,role in enumerate(roles,1):
            self.assertEqual(Coordinator(store).reserve(f"{i}:1:worker",role,HEAD,"historical",core(4660)),32)
        with self.assertRaises(ReservationDeferred):
            Coordinator(store).reserve("6:1:cache","historical-cache",HEAD,"historical",core(4660))
        for i,role in enumerate(roles,1):
            Coordinator(store).settle(f"{i}:1:worker",role,HEAD,i)
        stats=attribution(store.state)
        self.assertEqual([stats[r]["consumed"] for r in roles],[1,2,3,4,5])
        self.assertTrue(all(stats[r]["open"]==0 for r in roles))
        self.assertEqual(Coordinator(store).reserve("6:1:cache","historical-cache",HEAD,"historical",core(4660)),32)
    def test_cas_conflict_reloads_other_process_reservation(self):
        store=Store();store.contend=True
        with self.assertRaises(ReservationDeferred):
            Coordinator(store).reserve("1:1:cache","historical-cache",HEAD,"historical",core(4532))
        self.assertEqual(len(store.state[FIELD]),1)
    def test_no_replay_no_unknown_actor_no_automatic_reset_refund(self):
        store=Store();c=Coordinator(store)
        c.reserve("1:1:worker","release",HEAD,"historical",core(4532))
        for identity,snapshot in (("1:1:worker",core()),("2:1:worker",core(4532,456))):
            with self.assertRaises(ReservationDeferred):c.reserve(identity,"device",HEAD,"historical",snapshot)
        for role,head,consumption in (("qa",HEAD,1),("release","b"*40,1),("release",HEAD,33)):
            with self.assertRaises(ValueError):c.settle("1:1:worker",role,head,consumption)
        with self.assertRaises(ValueError):c.reserve("3:1:worker","unknown",HEAD,"historical",core())
        c.settle("1:1:worker","release",HEAD,4)
        with self.assertRaises(ValueError):c.settle("1:1:worker","release",HEAD,4)
    def test_admission_floor_and_local_grant_cap(self):
        store=Store();c=Coordinator(store)
        for snapshot in (core(319),core(4500)):
            with self.assertRaises(ReservationDeferred):c.reserve("1:1:cache","historical-cache",HEAD,"historical",snapshot)
        grant=c.reserve("1:1:cache","historical-cache",HEAD,"historical",core(4503))
        self.assertEqual(grant,3)
        budget=RequestBudget(core(5000));budget.restrict("historical",grant)
        for _ in range(3):budget.claim("historical")
        with self.assertRaises(QuotaDeferred):budget.claim("historical")
        self.assertEqual(budget.snapshot()["requests"]["historical"],3)
    def test_corrupt_reservation_records_fail_closed(self):
        store=Store();c=Coordinator(store)
        c.reserve("1:1:worker","qa",HEAD,"routine",core())
        store.state[FIELD]["1:1:worker"]["granted"]=97
        with self.assertRaises(ValueError):c.reserve("2:1:worker","device",HEAD,"routine",core())
