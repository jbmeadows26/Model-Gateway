"""Controlled contract tests only, not measured performance."""
import copy, unittest
from performance import build, summarize
from artifact_portfolio import CONTRACTS
from extended import GDIG

def fixture():
    key="gemma4-vision-litert"
    c=next(x for x in CONTRACTS if x["candidate"]==key)
    h="a"*40;d="b"*64
    r={"candidate":key,"canonical_checkpoint":"gemma-4-e2b-it","capability":"image-understanding",
       "evidence_state":"artifact-fixtures-verified","source_run":c["run"],"source_attempt":1,
       "artifact_identity":c["model"],"artifact_revision":c["revision"]}
    q={"candidate":key,"engine":"chromium","state":"artifact-fixtures-verified","artifact_id":42,
       "archive_sha256":d,"fixtures":4,"elapsed_ms":[4,2,1,3],"storage_bytes":2340870772,
       "runtime_version":"0.20.1","weight_sha256":GDIG}
    report={"schema":"gateway.qualification-artifact-inventory.v1","historical":True,
            "new_qualified_models":0,"production_approved":False,"source_head":h,
            "canonical_inventory":{"rows":[r]},"reports":[{"candidate":key,"source_run":c["run"],
             "source_attempt":1,"model":c["model"],"revision":c["revision"],"results":[q]}]}
    handoff={"schema":"gateway.planner-historical-evidence.v1","reportSHA256":d,"historical":True,
             "newQualifiedModels":0,"productionApproved":False,"sourceHead":h,"head":h,
             "candidates":[{"candidate":key,"evidenceState":r["evidence_state"],"sourceRun":c["run"],
             "sourceAttempt":1,"canonicalCheckpoint":r["canonical_checkpoint"],"executionAuthorized":False,
             "reuseEligible":False,"physicalDeviceCertified":False,"productionApproved":False,
             "receipts":[{"engine":"chromium","artifactId":42,"archiveSHA256":d,"fixtures":4}]}]}
    return report,handoff,d
class TestPerformance(unittest.TestCase):
    def test_observed_statistics(self):
        self.assertEqual(summarize([4,2,1,3]),{"samples":4,"min_ms":1,"median_ms":2.5,
            "p95_nearest_rank_ms":4,"max_ms":4,"raw_ms":[4,2,1,3]})
        out=build(*fixture());self.assertEqual(out["summary"]["timed_fixtures"],4)
        row=out["rows"][0]["measurements"][0]
        self.assertEqual(row["cache_integrity"]["verified_weight_bytes"],2340870772)
        for k in ["token_throughput","peak_memory_bytes","cold_start_ms"]:self.assertIsNone(row[k])
        self.assertFalse(out["execution_authorized"])
    def test_invalid_timing(self):
        for x in [[],[True],[-1],[float("inf")],[float("nan")],["3"]]:
            with self.subTest(x=x),self.assertRaises(ValueError):summarize(x)
    def test_corrupted_measurement_binding(self):
        for key,value in [("elapsed_ms",[1,2]),("artifact_id",99),("archive_sha256","c"*64),
                          ("storage_bytes",1),("weight_sha256","0"*64),("fixtures",3)]:
            r,h,d=fixture();r["reports"][0]["results"][0][key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):build(r,h,d)
    def test_authority_inflation(self):
        for key in ["executionAuthorized","reuseEligible","physicalDeviceCertified","productionApproved"]:
            r,h,d=fixture();h["candidates"][0][key]=True
            with self.subTest(key=key),self.assertRaises(ValueError):build(r,h,d)
    def test_digest_and_duplicate_receipt(self):
        r,h,d=fixture()
        with self.assertRaises(ValueError):build(r,h,"c"*64)
        h["candidates"][0]["receipts"].append(copy.deepcopy(h["candidates"][0]["receipts"][0]))
        with self.assertRaises(ValueError):build(r,h,d)
