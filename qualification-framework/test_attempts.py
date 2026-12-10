import unittest
from artifact_pilot import verify_upload_window, validate_run, HEAD, REPO
from artifact_portfolio import CONTRACTS
class Attempts(unittest.TestCase):
    def test_upload_time_binding(self):
        job={"steps":[{"name":"Run actions/upload-artifact@v4","status":"completed","conclusion":"success","started_at":"2026-12-08T08:59:46Z","completed_at":"2026-12-08T08:59:47Z"}]}
        meta={"created_at":"2026-12-08T08:59:47Z","updated_at":"2026-12-08T08:59:47Z"}
        verify_upload_window(meta,job)
        with self.assertRaises(ValueError):
            verify_upload_window(dict(meta,created_at="2026-12-08T08:35:40Z"),job)
        job["steps"][0]["conclusion"]="failure"
        with self.assertRaises(ValueError):
            verify_upload_window(meta,job)
    def test_attempt_is_explicit(self):
        c=next(c for c in CONTRACTS if c["candidate"]=="bert-private-ner")
        run=dict(id=c["run"],head_sha=HEAD,run_attempt=2,event="pull_request",path=".github/workflows/"+c["candidate"]+".yml",repository={"full_name":REPO},head_repository={"full_name":REPO},status="completed",conclusion="success")
        jobs=[dict(name=f"candidate ({e})",status="completed",conclusion="success",run_id=c["run"],head_sha=HEAD,run_attempt=2,steps=[dict(name=c["step"],status="completed",conclusion="success")]) for e in ("chromium","webkit","firefox")]
        validate_run(run,jobs,c)
        jobs[0]["run_attempt"]=1
        with self.assertRaises(ValueError):validate_run(run,jobs,c)
