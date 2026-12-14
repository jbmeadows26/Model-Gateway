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


class StaleSnapshotTests(unittest.TestCase):
    def test_intervening_full_settlement_exhausts_stale_reading(self):
        store=Store();a=Coordinator(store);b=Coordinator(store)
        old=a.capture(lambda:core(4532))
        b.reserve("1:1:worker","release",HEAD,"historical",core(4532))
        b.settle("1:1:worker","release",HEAD,32)
        with self.assertRaises(ReservationDeferred):
            a.reserve("2:1:cache","historical-cache",HEAD,"historical",old)
        self.assertEqual(len(store.state[FIELD]),1)

    def test_partial_settlement_charged_with_outstanding_grant(self):
        store=Store();a=Coordinator(store);b=Coordinator(store)
        old=a.capture(lambda:core(4550))
        b.reserve("1:1:worker","release",HEAD,"historical",core(4550))
        b.settle("1:1:worker","release",HEAD,19)
        self.assertEqual(b.reserve("2:1:worker","device",HEAD,"historical",core(4550)),31)
        with self.assertRaises(ReservationDeferred):
            a.reserve("3:1:cache","historical-cache",HEAD,"historical",old)
        b.settle("2:1:worker","device",HEAD,7)
        self.assertEqual(a.reserve("3:1:cache","historical-cache",HEAD,"historical",old),24)

    def test_settlement_during_capture_is_not_exempt(self):
        store=Store();a=Coordinator(store);b=Coordinator(store)
        b.reserve("1:1:worker","qa",HEAD,"historical",core(4532))
        def measure():
            b.settle("1:1:worker","qa",HEAD,32)
            return core(4532)
        old=a.capture(measure)
        with self.assertRaises(ReservationDeferred):
            a.reserve("2:1:cache","historical-cache",HEAD,"historical",old)

    def test_fresh_measurement_does_not_double_charge_already_settled(self):
        store=Store();c=Coordinator(store)
        c.reserve("1:1:worker","qa",HEAD,"historical",core(4564))
        c.settle("1:1:worker","qa",HEAD,32)
        fresh=c.capture(lambda:core(4532))
        self.assertEqual(c.reserve("2:1:cache","historical-cache",HEAD,"historical",fresh),32)
        # A raw reading has no watermark and cannot claim that exemption.
        other=Store();other.state=copy.deepcopy(store.state)
        Coordinator(other).settle("2:1:cache","historical-cache",HEAD,0)
        with self.assertRaises(ReservationDeferred):
            Coordinator(other).reserve("3:1:cache","historical-cache",HEAD,"historical",core(4532))

    def test_cas_retry_keeps_original_watermark_when_peer_settles(self):
        class SettlingStore(Store):
            def save(self,prior,sha,updated):
                if self.contend:
                    self.contend=False
                    self.state,_=reserve(self.state,"99:1:peer","device",HEAD,"historical",core(4532))
                    self.state=settle(self.state,"99:1:peer","device",HEAD,32)
                    raise Conflict("concurrent reservation and settlement")
                super().save(prior,sha,updated)
        store=SettlingStore();c=Coordinator(store)
        calls=[]
        old=c.capture(lambda:(calls.append("measure"),core(4532))[1])
        store.contend=True
        with self.assertRaises(ReservationDeferred):
            c.reserve("1:1:cache","historical-cache",HEAD,"historical",old)
        self.assertEqual(calls,["measure"])
        self.assertEqual(list(store.state[FIELD]),["99:1:peer"])

    def test_admission_and_buffer_boundaries_after_settlement(self):
        store=Store();c=Coordinator(store)
        old=c.capture(lambda:{"limit":400,"remaining":320,"reset":123})
        self.assertEqual(c.reserve("1:1:worker","qa",HEAD,"routine",{"limit":400,"remaining":321,"reset":123}),61)
        c.settle("1:1:worker","qa",HEAD,1)
        with self.assertRaises(ReservationDeferred):
            c.reserve("2:1:worker","device",HEAD,"routine",old)
        fresh=c.capture(lambda:{"limit":320,"remaining":320,"reset":123})
        self.assertEqual(c.reserve("2:1:worker","device",HEAD,"routine",fresh),64)
        budget=RequestBudget({"limit":320,"remaining":320,"reset":123})
        budget.restrict("routine",64)
        for _ in range(64):budget.claim("routine")
        self.assertEqual(budget.remaining,256)
        with self.assertRaises(QuotaDeferred):budget.claim("routine")

    def test_old_window_grant_and_rewritten_history_fail_closed(self):
        store=Store();c=Coordinator(store)
        c.reserve("1:1:worker","release",HEAD,"historical",core(4532,123))
        fresh=c.capture(lambda:core(4532,456))
        with self.assertRaises(ReservationDeferred):
            c.reserve("2:1:cache","historical-cache",HEAD,"historical",fresh)
        c.settle("1:1:worker","release",HEAD,32)
        with self.assertRaises(ReservationDeferred):
            c.reserve("2:1:cache","historical-cache",HEAD,"historical",fresh)
        current=c.capture(lambda:core(4532,456))
        store.state[FIELD]["1:1:worker"]["consumed"]=0
        store.state["revision"]+=1
        with self.assertRaises(ValueError):
            c.reserve("2:1:cache","historical-cache",HEAD,"historical",current)

    def test_zero_settlement_releases_only_unused_capacity(self):
        store=Store();c=Coordinator(store)
        old=c.capture(lambda:core(4532))
        c.reserve("1:1:worker","qa",HEAD,"historical",core(4532))
        c.settle("1:1:worker","qa",HEAD,0)
        self.assertEqual(c.reserve("2:1:cache","historical-cache",HEAD,"historical",old),32)
