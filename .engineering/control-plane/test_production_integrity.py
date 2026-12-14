"""Production transport tests; no network, no rehearsal reruns."""
import base64
import copy
import unittest
from unittest.mock import patch
from ledger import URL,BRANCH
from state_boundary import SeparatedStateStore,STATE_QUERY,StateConflict
from state_qualification import blob_sha,state_bytes

def initial():
    return {"schema":1,"revision":20,"lease":None,"tasks":[]}
def obj(state,wrapped=True):
    raw=state_bytes(state)
    return {"encoding":"base64","sha":blob_sha(raw),"content":(base64.encodebytes(raw) if wrapped else base64.b64encode(raw)).decode("ascii")}

class ProductionIntegrityTests(unittest.TestCase):
    def setUp(self):
        self.store=SeparatedStateStore("product","state",writable=True)
        self.before=initial();self.after=dict(self.before,revision=21)
        self.prior=obj(self.before);self.expected=obj(self.after)
    def test_wrapped_load_exact_blob_and_content(self):
        for content in (self.prior["content"],self.prior["content"].replace("\n","\r\n"),obj(self.before,False)["content"]):
            with patch.object(self.store,"request",return_value=dict(self.prior,content=content)) as api:
                self.assertEqual(self.store.load(),(self.before,self.prior["sha"]))
                api.assert_called_once_with("GET",URL+STATE_QUERY)
    def test_bad_encoding_payload_and_sha_fail_closed(self):
        for changed in (dict(self.prior,content=self.prior["content"]+"!"),dict(self.prior,content=" "+self.prior["content"]),
                        dict(self.prior,content=self.prior["content"].replace("\n","\t")),
                        dict(self.prior,content="Zh=="),dict(self.prior,sha="0"*40),
                        dict(self.prior,encoding="utf8"),dict(self.prior,content=obj(self.after)["content"])):
            a=SeparatedStateStore("p","s")
            with patch.object(a,"request",return_value=changed),self.assertRaises(ValueError):a.load()
            self.assertTrue(a._blocked)
    def test_write_response_and_bounded_predecessor_readback(self):
        with patch.object(self.store,"request",side_effect=[{"content":{"sha":self.expected["sha"]}},self.prior,self.expected]) as api,patch("state_boundary.time.sleep") as wait:
            self.store.save(self.before,self.prior["sha"],self.after)
            calls=api.call_args_list
            self.assertEqual([c.args[0] for c in calls],["PUT","GET","GET"])
            self.assertEqual(calls[0].args[2]["branch"],BRANCH)
            self.assertEqual(calls[0].args[2]["sha"],self.prior["sha"])
            self.assertEqual(base64.b64decode(calls[0].args[2]["content"],validate=True),state_bytes(self.after))
            wait.assert_called_once_with(1)
    def test_invalid_success_sha_and_corrupt_readback_stop_no_retry(self):
        for responses in ([{"content":{"sha":"0"*40}}],[{"content":{"sha":self.expected["sha"]}},dict(self.expected,content=self.prior["content"])],
                          [{"content":{"sha":self.expected["sha"]}},obj(dict(self.before,revision=22))]):
            a=SeparatedStateStore("p","s")
            with patch.object(a,"request",side_effect=responses) as api,patch("state_boundary.time.sleep") as wait:
                with self.assertRaises(ValueError):a.save(self.before,self.prior["sha"],self.after)
                self.assertEqual(sum(c.args[0]=="PUT" for c in api.call_args_list),1)
                wait.assert_not_called()
                self.assertTrue(a._blocked)
                with self.assertRaises(ValueError):a.save(self.before,self.prior["sha"],self.after)
    def test_stale_readback_is_bounded_and_not_a_cas_retry(self):
        with patch.object(self.store,"request",side_effect=[{"content":{"sha":self.expected["sha"]}}]+[self.prior]*4) as api,patch("state_boundary.time.sleep") as wait:
            with self.assertRaises(ValueError):self.store.save(self.before,self.prior["sha"],self.after)
            self.assertEqual([c.args[0] for c in api.call_args_list],["PUT","GET","GET","GET","GET"])
            self.assertEqual([c.args[0] for c in wait.call_args_list],[1,2,3])
            self.assertTrue(self.store._blocked)
    def test_true_cas_conflict_preserves_bounded_caller_reconciliation(self):
        with patch.object(self.store,"request",side_effect=StateConflict(409)) as api:
            with self.assertRaises(StateConflict):self.store.save(self.before,self.prior["sha"],self.after)
            api.assert_called_once()
            self.assertFalse(self.store._blocked)
    def test_reader_cannot_save(self):
        a=SeparatedStateStore("p","r",writable=False)
        with patch.object(a,"request") as api,self.assertRaises(ValueError):
            a.save(self.before,self.prior["sha"],self.after)
        api.assert_not_called()
