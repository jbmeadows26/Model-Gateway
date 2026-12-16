"""Mixed-priority cross-workflow reservation tests; in-memory CAS only."""
import copy
import unittest
from ledger import Conflict
from github_supervisor import RequestBudget,QuotaDeferred
from rest_quota import Coordinator,ReservationDeferred,reserve,attribution,FIELD
from test_rest_quota import Store,HEAD,core

class MixedPriorityTests(unittest.TestCase):
    def test_reproduced_4532_historical_then_routine_rejected(self):
        store=Store();h=Coordinator(store);r=Coordinator(store)
        reading=lambda:core(4532)
        self.assertEqual(h.reserve("111:1:cache","historical-cache",HEAD,"historical",h.capture(reading)),32)
        before=copy.deepcopy(store.state)
        with self.assertRaises(ReservationDeferred):
            r.reserve("222:1:supervisor","supervisor",HEAD,"routine",r.capture(reading))
        self.assertEqual(store.state,before)
        self.assertEqual(4532-sum(x["granted"] for x in store.state[FIELD].values()),4500)

    def test_routine_grant_bounded_to_remaining_historical_slack(self):
        store=Store();h=Coordinator(store);r=Coordinator(store)
        reading=lambda:core(4560)
        self.assertEqual(h.reserve("1:1:cache","historical-cache",HEAD,"historical",h.capture(reading)),32)
        grant=r.reserve("2:1:supervisor","supervisor",HEAD,"routine",r.capture(reading))
        self.assertEqual(grant,28)
        budget=RequestBudget(reading());budget.restrict("routine",grant)
        for _ in range(grant):budget.claim("routine")
        with self.assertRaises(QuotaDeferred):budget.claim("routine")
        self.assertEqual(4560-32-grant,4500)

    def test_reverse_order_historical_defers_without_revoking_routine(self):
        store=Store();r=Coordinator(store);h=Coordinator(store)
        reading=lambda:core(4532)
        self.assertEqual(r.reserve("1:1:supervisor","supervisor",HEAD,"routine",r.capture(reading)),96)
        before=copy.deepcopy(store.state)
        with self.assertRaises(ReservationDeferred):
            h.reserve("2:1:cache","historical-cache",HEAD,"historical",h.capture(reading))
        self.assertEqual(store.state,before)

    def test_reverse_order_historical_grant_only_if_all_open_grants_fit(self):
        store=Store();r=Coordinator(store);h=Coordinator(store)
        reading=lambda:core(4620)
        self.assertEqual(r.reserve("1:1:supervisor","supervisor",HEAD,"routine",r.capture(reading)),96)
        self.assertEqual(h.reserve("2:1:cache","historical-cache",HEAD,"historical",h.capture(reading)),24)
        with self.assertRaises(ReservationDeferred):
            Coordinator(store).reserve("3:1:qa","qa",HEAD,"routine",Coordinator(store).capture(reading))
        self.assertEqual(4620-96-24,4500)

    def test_intervening_settled_consumption_with_active_historical(self):
        store=Store();h=Coordinator(store);a=Coordinator(store);b=Coordinator(store)
        reading=lambda:core(4560)
        stale=b.capture(reading)
        h.reserve("1:1:cache","historical-cache",HEAD,"historical",h.capture(reading))
        self.assertEqual(a.reserve("2:1:release","release",HEAD,"routine",a.capture(reading)),28)
        a.settle("2:1:release","release",HEAD,20)
        self.assertEqual(b.reserve("3:1:qa","qa",HEAD,"routine",stale),8)
        self.assertEqual(4560-32-20-8,4500)
        self.assertEqual(attribution(store.state)["release"]["consumed"],20)

    def test_only_last_protected_settlement_releases_priority_floor(self):
        store=Store();c=Coordinator(store)
        reading=lambda:core(4564)
        stale=c.capture(reading)
        for i in (1,2):
            self.assertEqual(c.reserve(f"{i}:1:cache","historical-cache",HEAD,"historical",c.capture(reading)),32)
        c.settle("1:1:cache","historical-cache",HEAD,32)
        with self.assertRaises(ReservationDeferred):
            c.reserve("3:1:routine","supervisor",HEAD,"routine",stale)
        c.settle("2:1:cache","historical-cache",HEAD,20)
        self.assertEqual(c.reserve("3:1:routine","supervisor",HEAD,"routine",stale),96)
        self.assertEqual(attribution(store.state)["historical-cache"]["consumed"],52)

    def test_old_window_abandoned_historical_preserves_floor(self):
        store=Store();c=Coordinator(store)
        c.reserve("1:1:cache","historical-cache",HEAD,"historical",c.capture(lambda:core(4532,123)))
        fresh=c.capture(lambda:core(4532,456))
        with self.assertRaises(ReservationDeferred):
            c.reserve("2:1:routine","supervisor",HEAD,"routine",fresh)
        self.assertEqual(attribution(store.state)["historical-cache"]["unresolvedGrant"],32)

    def test_unknown_pool_limits_rounding_and_minimum_buffer(self):
        store=Store();c=Coordinator(store)
        c.reserve("1:1:cache","historical-cache",HEAD,"historical",c.capture(lambda:core(4532)))
        smaller=lambda:{"limit":4000,"remaining":4000,"reset":456}
        with self.assertRaises(ReservationDeferred):
            c.reserve("2:1:routine","supervisor",HEAD,"routine",c.capture(smaller))
        small=Store();q=Coordinator(small)
        measure=lambda:{"limit":321,"remaining":321,"reset":123}
        self.assertEqual(q.reserve("1:1:cache","historical-cache",HEAD,"historical",q.capture(measure)),32)
        with self.assertRaises(ReservationDeferred):
            q.reserve("2:1:routine","supervisor",HEAD,"routine",q.capture(measure))
        # No protected grant: existing minimum admission and floor still apply.
        base=Coordinator(Store())
        with self.assertRaises(ReservationDeferred):
            base.reserve("1:1:qa","qa",HEAD,"routine",base.capture(lambda:{"limit":320,"remaining":319,"reset":123}))
        self.assertEqual(base.reserve("1:1:qa","qa",HEAD,"routine",base.capture(lambda:{"limit":320,"remaining":320,"reset":123})),64)

    def test_mixed_priority_cas_contention_both_commit_orders(self):
        class Contended(Store):
            def __init__(self,peer_category):
                super().__init__();self.peer_category=peer_category;self.saves=0
            def save(self,prior,sha,updated):
                self.saves+=1
                if self.saves==1:
                    self.state,_=reserve(self.state,"99:1:peer","qa",HEAD,self.peer_category,core(4532))
                    raise Conflict("peer wins CAS")
                super().save(prior,sha,updated)
        for peer,loser in (("historical","routine"),("routine","historical")):
            with self.subTest(peer=peer):
                store=Contended(peer);c=Coordinator(store);measurements=[]
                stale=c.capture(lambda:(measurements.append(1),core(4532))[1])
                with self.assertRaises(ReservationDeferred):
                    c.reserve("1:1:other","supervisor",HEAD,loser,stale)
                self.assertEqual(measurements,[1])
                self.assertEqual(store.saves,1)
                self.assertEqual(list(store.state[FIELD]),["99:1:peer"])

    def test_all_participating_actors_share_one_active_floor(self):
        store=Store();h=Coordinator(store);reading=lambda:core(5000)
        h.reserve("1:1:cache","historical-cache",HEAD,"historical",h.capture(reading))
        roles=("release","device","multimodal","multi-model","qa","supervisor")
        grants=[]
        for i,role in enumerate(roles,2):
            c=Coordinator(store)
            try:grants.append(c.reserve(f"{i}:1:worker",role,HEAD,"routine",c.capture(reading)))
            except ReservationDeferred:grants.append(0)
        self.assertEqual(grants,[96,96,96,96,84,0])
        self.assertEqual(5000-32-sum(grants),4500)
        for i,(role,grant) in enumerate(zip(roles,grants),2):
            if grant:Coordinator(store).settle(f"{i}:1:worker",role,HEAD,grant)
        report=attribution(store.state)
        self.assertEqual(sum(report[r]["consumed"] for r in roles),468)
        self.assertEqual(report["historical-cache"]["unresolvedGrant"],32)
