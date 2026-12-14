"""Targeted deterministic tests for the new qualification-only path."""
import unittest
from unittest.mock import Mock,patch
import restricted_cache_reconciliation as r

class CacheQualificationTests(unittest.TestCase):
    def test_quota_preflight_once_per_credential_and_threshold(self):
        def core(remaining):return {"limit":5000,"remaining":remaining,"used":5000-remaining,"reset":123}
        with patch.object(r.q,"quota_snapshot",side_effect=[core(4499),core(4900),core(4900)]) as read:
            self.assertIsNone(r.admission(("p","r","w")))
            self.assertEqual([x.args for x in read.call_args_list],[("p","product"),("r","reader"),("w","writer")])
        with patch.object(r.q,"quota_snapshot",side_effect=[core(4500),core(4900),core(4900)]) as read:
            self.assertEqual(r.admission(("p","r","w"))["product"]["remaining"],4500)
            self.assertEqual(read.call_count,3)
    def test_snapshot_replay_never_reuses_mutated_page_or_performs_extra_request(self):
        a=Mock();a.budget=object();a.call.return_value={"workflow_runs":[{"id":1,"run_attempt":1,"head_sha":"a"*40}]}
        s=r.SnapshotAPI(a);query={"page":1}
        page=s.call("GET","/actions/runs",query)
        page["workflow_runs"][0]["id"]=99
        s.replay=True
        self.assertEqual(s.call("GET","/actions/runs",query)["workflow_runs"][0]["id"],1)
        with self.assertRaises(r.QuotaDeferred):s.call("GET","/actions/runs/1/attempts/1")
        with self.assertRaises(ValueError):s.call("GET","/actions/runs",{"page":2})
        with self.assertRaises(ValueError):s.call("POST",r.INBOX,body="test")
        self.assertEqual(a.call.call_count,1)
        self.assertEqual(s.deferred_reads,1)
        self.assertEqual(s.replayed_pages,1)
    def test_failed_credential_admission_stops_even_with_product_headroom(self):
        core={"limit":5000,"remaining":4900,"used":100,"reset":123}
        with patch.object(r.q,"quota_snapshot",side_effect=[core,r.q.QuotaBlocked("fixture"),core]) as read:
            self.assertIsNone(r.admission(("p","r","w")))
            self.assertEqual(read.call_count,3)
