"""Synthetic contract tests, not actual inference."""
import unittest
from canonical import IDENTITIES, REJECTIONS, inventory, verify_isolation
from artifact_pilot import HEAD, REPO
class Canonical(unittest.TestCase):
    def setup_data(self):
        registry={"candidates":{k:{} for k in IDENTITIES}}
        coverage=[{"candidate":k,"state":"artifact-fixtures-verified"} for k in IDENTITIES]
        return registry,coverage
    def reports(self):
        from artifact_portfolio import CONTRACTS, ENGINES
        from extended import GDIG
        return [dict(candidate=c["candidate"],source_run=c["run"],source_attempt=c.get("attempt",1),
                     model=c["model"],revision=c["revision"],qualification="not-determined",
                     results=[dict(candidate=c["candidate"],engine=e,state="artifact-fixtures-verified",
                                   artifact_id=100*i+j+1,archive_sha256="a"*64,fixtures=1,
                                   **(dict(runtime_version="0.20.1",weight_sha256=GDIG,storage_bytes=2340870772)
                                      if c.get("kind","").startswith("gemma-") else {}))
                              for j,e in enumerate(c.get("engines",ENGINES))])
                for i,c in enumerate(CONTRACTS)]
    def test_modalities_do_not_inflate_checkpoint_count(self):
        registry,coverage=self.setup_data()
        result=inventory(registry,coverage,self.reports(),[])
        self.assertEqual(result["registered_capabilities"],25)
        self.assertEqual(result["distinct_checkpoint_candidates"],21)
        self.assertEqual(result["distinct_checkpoints_with_verified_artifact_fixtures"],18)
        self.assertEqual(result["new_qualified_models"],0)
        self.assertFalse(result["qualification_count_authoritative"])
        self.assertEqual(result["evidence_state_counts"]["isolation-unverified"],4)
    def test_unknown_candidate_fails_closed(self):
        registry,coverage=self.setup_data()
        registry["candidates"]["unknown"]={}
        with self.assertRaises(ValueError): inventory(registry,coverage,[],[])
    def test_isolation_is_not_inference(self):
        key="flan-t5-small-general"
        run_id, failure_id, name=REJECTIONS[key]
        run=dict(id=run_id,head_sha=HEAD,run_attempt=1,event="pull_request",
                 path=".github/workflows/"+key+".yml",repository={"full_name":REPO},
                 head_repository={"full_name":REPO},status="completed",conclusion="success")
        job=dict(run_id=run_id,head_sha=HEAD,run_attempt=1,status="completed")
        jobs=[dict(job,name=name,conclusion="success"),dict(job,name="candidate",conclusion="skipped")]
        result=verify_isolation(key,run,jobs)
        self.assertFalse(result["actual_native_execution"])
        self.assertEqual(result["historical_failure_run"],failure_id)
        jobs[1]["conclusion"]="success"
        with self.assertRaises(ValueError):verify_isolation(key,run,jobs)

    def test_coverage_labels_cannot_replace_artifact_receipts(self):
        registry,coverage=self.setup_data()
        result=inventory(registry,coverage,[],[])
        self.assertEqual(result["distinct_checkpoints_with_verified_artifact_fixtures"],0)
        self.assertEqual(result["evidence_state_counts"]["blocked"],21)
        self.assertFalse(result["qualification_count_authoritative"])

    def test_receipt_identity_and_engine_provenance(self):
        import copy
        registry,coverage=self.setup_data()
        reports=self.reports()
        key="bge-private-retrieval"
        def state(data):
            return next(r for r in inventory(registry,coverage,data,[])["rows"] if r["candidate"]==key)["evidence_state"]
        self.assertEqual(state(reports),"artifact-fixtures-verified")
        for mutate in (
            lambda r:r.update(source_run=r["source_run"]+1),
            lambda r:r.update(source_attempt=99),
            lambda r:r.update(model="unrelated"),
            lambda r:r.update(revision="b"*40),
            lambda r:r.update(qualification="qualified"),
            lambda r:r["results"][0].update(archive_sha256="invalid"),
            lambda r:r["results"][0].update(candidate="other"),
            lambda r:r["results"][0].update(artifact_id=r["results"][1]["artifact_id"]),
            lambda r:r["results"][0].update(engine=r["results"][1]["engine"]),
            lambda r:r["results"][0].update(weight_sha256="b"*64),
            lambda r:r["results"].pop(),
        ):
            altered=copy.deepcopy(reports)
            mutate(next(r for r in altered if r["candidate"]==key))
            self.assertEqual(state(altered),"blocked")
        self.assertEqual(state(reports+[copy.deepcopy(next(r for r in reports if r["candidate"]==key))]),"blocked")

    def test_runtime_provenance_is_exact_not_merely_consistent(self):
        import copy
        registry,coverage=self.setup_data()
        reports=self.reports()
        def state(data,key):
            return next(r for r in inventory(registry,coverage,data,[])["rows"] if r["candidate"]==key)["evidence_state"]
        key="gemma4-e2b-litert"
        self.assertEqual(state(reports,key),"artifact-fixtures-verified")
        for patch in ({"runtime_version":"9.9.9"},{"runtime_version":None},
                      {"weight_sha256":"b"*64},{"weight_sha256":None},
                      {"storage_bytes":0},{"storage_bytes":2340870772.0}):
            altered=copy.deepcopy(reports)
            for row in next(r for r in altered if r["candidate"]==key)["results"]: row.update(patch)
            self.assertEqual(state(altered,key),"blocked")
        key="bge-private-retrieval"
        altered=copy.deepcopy(reports)
        for row in next(r for r in altered if r["candidate"]==key)["results"]:
            row.update(runtime_version="0.20.1",weight_sha256="b"*64)
        self.assertEqual(state(altered,key),"blocked")

    def test_isolation_handoff_cannot_fabricate_or_duplicate_rejection(self):
        registry,coverage=self.setup_data()
        key="flan-t5-small-general"
        run,failure,_=REJECTIONS[key]
        receipt=dict(candidate=key,state="rejected-isolation-only",source_run=run,
                     source_attempt=1,historical_failure_run=failure,actual_native_execution=False)
        def state(rows):
            return next(r for r in inventory(registry,coverage,self.reports(),rows)["rows"]
                        if r["candidate"]==key)["evidence_state"]
        self.assertEqual(state([receipt]),"rejected-isolation-only")
        self.assertEqual(state([receipt,receipt]),"isolation-unverified")
        for patch in ({"source_run":0},{"historical_failure_run":0},
                      {"source_attempt":2},{"actual_native_execution":True}):
            self.assertEqual(state([dict(receipt,**patch)]),"isolation-unverified")
