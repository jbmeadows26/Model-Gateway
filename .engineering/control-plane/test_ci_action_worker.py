import unittest
from ci_action_worker import plan, finalize, CODER_JOB, FIRST_REVIEW_JOB, LICENSE_JOB, HISTORICAL, LICENSE_RUN, CANDIDATE
def event(ident,job,name,conclusion,decision):
    return dict(run=ident[0],head=ident[1],attempt=ident[2],job=job,name=name,conclusion=conclusion,decision=decision,failedSteps=[],automaticRetry=False,promotion=False,actionRequired="engineering",status="queued")
class WorkerTests(unittest.TestCase):
    def setUp(self):
        self.ident=(999999,"a"*40,1)
        self.old=[event(HISTORICAL,CODER_JOB,"cpu-coder-native","success","independent_review_required"),
                  event(HISTORICAL,FIRST_REVIEW_JOB,"cpu-reviewer-native","failure","audit_preflight"),
                  event(LICENSE_RUN,LICENSE_JOB,"cpu-reviewer-native","failure","audit_preflight")]
        self.state={"schema":1,"task":"EG94-ledger-missing-lease","revision":3,"repair":{"preserved":True},"cpuQualificationEvents":self.old}
        self.proof={"run":HISTORICAL[0],"job":CODER_JOB,"head":HISTORICAL[1],"tests":"9/9","candidateSha256":CANDIDATE,"independentModelReviewRequired":True,"productionApproved":False}
    def test_success_and_preflight_trigger_one_corrective_run(self):
        updated,selected=plan(self.state,self.old,self.proof,self.ident)
        self.assertTrue(selected)
        self.assertEqual(updated["repair"],self.state["repair"])
        self.assertEqual(updated["cpuQualificationEvents"][0]["status"],"awaiting_independent_review")
        self.assertEqual(updated["cpuQualificationEvents"][1]["status"],"superseded")
        self.assertEqual(updated["ciRemediation"]["state"],"reserved")
        self.assertEqual(plan(updated,self.old,self.proof,self.ident),(None,False))
    def test_missing_actual_evidence_fails_closed(self):
        with self.assertRaises(ValueError): plan(self.state,self.old,{**self.proof,"tests":"8/9"},self.ident)
        with self.assertRaises(ValueError): plan(self.state,self.old[:1],self.proof,self.ident)
    def test_failure_kept_blocked_no_retry(self):
        updated,_=plan(self.state,self.old,self.proof,self.ident)
        result=event(self.ident,999,"cpu-reviewer-native","failure","audit_native_execution_or_quality")
        updated["cpuQualificationEvents"].append(result)
        done=finalize(updated,self.old+[result],self.ident)
        self.assertEqual(done["ciRemediation"]["state"],"blocked")
        self.assertEqual(done["cpuQualificationEvents"][-1]["status"],"awaiting_engineering_audit")
        self.assertFalse(done["ciRemediation"]["qualityRetry"])
        self.assertEqual(plan(done,self.old+[result],self.proof,self.ident),(None,False))
    def test_success_does_not_promote(self):
        updated,_=plan(self.state,self.old,self.proof,self.ident)
        result=event(self.ident,999,"cpu-reviewer-native","success","actual_candidate_review_required")
        updated["cpuQualificationEvents"].append(result)
        done=finalize(updated,self.old+[result],self.ident)
        self.assertEqual(done["ciRemediation"]["state"],"screen_passed")
        self.assertFalse(done["ciRemediation"]["productionApproved"])
        self.assertEqual(done["cpuQualificationEvents"][0]["status"],"awaiting_independent_approval")
    def test_distinct_runtime_repair_has_its_own_single_reservation(self):
        from ci_action_worker import RUNTIME_JOB,RUNTIME_RUN
        prior,_=plan(self.state,self.old,self.proof,RUNTIME_RUN)
        failed=event(RUNTIME_RUN,RUNTIME_JOB,"cpu-reviewer-native","failure","audit_native_execution_or_quality")
        prior["cpuQualificationEvents"].append(failed)
        blocked=finalize(prior,self.old+[failed],RUNTIME_RUN)
        updated,selected=plan(blocked,self.old+[failed],self.proof,self.ident)
        self.assertTrue(selected)
        self.assertEqual(updated["ciRemediation"]["state"],"blocked")
        self.assertEqual(updated["ciRuntimeRemediation"]["sourceJob"],RUNTIME_JOB)
        self.assertFalse(updated["ciRuntimeRemediation"]["qualityRetry"])
        self.assertEqual(plan(updated,self.old+[failed],self.proof,self.ident),(None,False))
        result=event(self.ident,999,"cpu-reviewer-native","failure","audit_acceptance_failure")
        updated["cpuQualificationEvents"].append(result)
        done=finalize(updated,self.old+[failed,result],self.ident)
        self.assertEqual(done["ciRuntimeRemediation"]["state"],"blocked")
        self.assertEqual(plan(done,self.old+[failed,result],self.proof,self.ident),(None,False))

    def test_unverified_queued_event_cannot_be_disposed(self):
        extra=event(self.ident,999,"cpu-coder-native","failure","audit_acceptance_failure")
        self.state["cpuQualificationEvents"]=[extra]
        with self.assertRaises(ValueError):
            plan(self.state,[],self.proof,self.ident)
        self.assertEqual(extra["status"],"queued")
        self.assertEqual(self.state["revision"],3)
        updated,selected=plan(self.state,[extra],self.proof,self.ident)
        self.assertFalse(selected)
        self.assertEqual(updated["cpuQualificationEvents"][0]["status"],"awaiting_engineering_audit")
        self.assertEqual(updated["revision"],4)

    def test_event_identity_includes_run_and_attempt(self):
        from ci_action_worker import verify_event
        original=self.old[0]
        other={**original,"attempt":2}
        with self.assertRaises(ValueError):
            verify_event(original,[other])
        verify_event(original,[other,original])
        with self.assertRaises(ValueError):
            verify_event(original,[original,dict(original)])
        with self.assertRaises(ValueError):
            verify_event(original,[{**original,"head":"b"*40}])

    def test_newly_queued_event_is_reloaded_and_routed_without_retry(self):
        from unittest.mock import patch
        from ci_action_worker import verified_for_state,RUNTIME_RUN
        extra=event(self.ident,999,"cpu-coder-native","failure","audit_acceptance_failure")
        self.state["cpuQualificationEvents"]=[extra]
        with patch("ci_action_worker.capture",side_effect=lambda api,i:[extra] if i==self.ident else []) as capture:
            evidence=verified_for_state(object(),self.state,self.ident,"finalize")
        self.assertEqual(evidence,[extra])
        self.assertEqual([c.args[1] for c in capture.call_args_list],[HISTORICAL,LICENSE_RUN,RUNTIME_RUN,self.ident])
        updated=finalize(self.state,evidence,self.ident)
        self.assertEqual(updated["cpuQualificationEvents"][0]["status"],"awaiting_engineering_audit")
        self.assertFalse(updated["cpuQualificationEvents"][0]["automaticRetry"])
        self.assertNotIn("ciRemediation",updated)
        self.assertEqual(self.state["cpuQualificationEvents"][0]["status"],"queued")

    def test_newly_queued_event_requires_actual_matching_job(self):
        from unittest.mock import patch
        from ci_action_worker import verified_for_state
        extra=event(self.ident,999,"cpu-coder-native","success","independent_review_required")
        self.state["cpuQualificationEvents"]=[extra]
        with patch("ci_action_worker.capture",return_value=[]):
            evidence=verified_for_state(object(),self.state,self.ident,"claim")
        with self.assertRaises(ValueError):
            plan(self.state,evidence,self.proof,self.ident)
