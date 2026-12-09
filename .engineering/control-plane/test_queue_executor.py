import unittest
from queue_executor import credentials,finish
from ledger import claim
H="a"*40
class QueueExecutorTests(unittest.TestCase):
    def test_reject_missing_credential_jobs(self):
        self.assertEqual(credentials(None,[],H)["decision"],"audit")
    def test_no_unapproved_security_promotion(self):
        s={"schema":1,"revision":0,"lease":None,"tasks":[{"id":"EG94-security-audit","priority":0,"attempts":0,"state":"ready","dependencies":[]}]}
        leased=claim(s,"owner",H,0)
        with self.assertRaises(ValueError): finish(leased,leased["lease"],{"head":H,"decision":"verified"},1)
        out=finish(leased,leased["lease"],{"head":H,"decision":"audit"},1)
        self.assertEqual(out["tasks"][0]["state"],"audit")
        self.assertIsNone(out["lease"])
    def test_no_stale_disposition(self):
        s={"schema":1,"revision":0,"lease":None,"tasks":[{"id":"EG94-credential-isolation","priority":0,"attempts":0,"state":"ready","dependencies":[]}]}
        leased=claim(s,"owner",H,0)
        with self.assertRaises(ValueError): finish(leased,leased["lease"],{"head":"b"*40,"decision":"verified"},1)
        with self.assertRaises(ValueError): finish(leased,leased["lease"],{"head":H,"decision":"verified"},900)
