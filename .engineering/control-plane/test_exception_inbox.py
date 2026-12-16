import unittest
from unittest.mock import patch
from exception_inbox import pending,publish,marker,message

def event(job=123):
    return {"run":42,"attempt":1,"job":job,"head":"a"*40,"name":"cpu-reviewer-native","conclusion":"failure","decision":"audit_native_execution_or_quality","failedSteps":[],"status":"awaiting_engineering_audit","action":{"kind":"corrective_run_completed","job":job}}

def state(*events):
    return {"schema":1,"task":"EG94-ledger-missing-lease","revision":9,"cpuQualificationEvents":list(events)}

class FakeInbox:
    def __init__(self): self.keys=set();self.calls=[]
    def existing(self): return set(self.keys)
    def request(self,method,page=None,body=None):
        self.calls.append(body)
        self.keys.add(body.splitlines()[0])
        return {"id":99,"user":{"login":"github-actions[bot]"},"body":body}

class InboxTests(unittest.TestCase):
    def test_only_canonical_unresolved_failure(self):
        e=event();old=event(124);old["action"]["job"]=123
        self.assertEqual(pending(state(e,old)),[e])
        e["status"]="resolved"
        self.assertEqual(pending(state(e)),[])
    def test_publish_once_and_never_copy_raw_content(self):
        e=event();e["raw"]="DO NOT PUBLISH"
        i=FakeInbox()
        with patch("exception_inbox.capture",return_value=[e]):
            self.assertEqual(publish(None,i,state(e))["published"],1)
            self.assertEqual(publish(None,i,state(e))["deduplicated"],1)
        self.assertEqual(len(i.calls),1)
        self.assertIn(marker(e),i.calls[0])
        self.assertNotIn("DO NOT PUBLISH",i.calls[0])
    def test_mismatched_job_rejected(self):
        i=FakeInbox()
        with patch("exception_inbox.capture",return_value=[event(124)]):
            with self.assertRaises(ValueError): publish(None,i,state(event()))
        self.assertEqual(i.calls,[])
    def test_bad_identity_and_duplicate_denied(self):
        e=event()
        with self.assertRaises(ValueError): pending(state(e,e))
        e["head"]="unsafe"
        with self.assertRaises(ValueError): pending(state(e))
