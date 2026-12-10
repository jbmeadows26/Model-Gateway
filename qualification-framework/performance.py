"""Standardize observed legacy measurements after actual artifact validation.

No new inference; no estimated physical-device capability, reuse or release authority.
Latency refers only to the frozen fixture's recorded wall time, not token throughput.
"""
import hashlib, math, re, statistics
from pathlib import Path
from artifact_pilot import require, unique_json
from artifact_portfolio import CONTRACTS
from extended import GDIG

MEASURED = {
    "nomic-private-retrieval": (3, "retrieval-fixture-wall-time"),
    "gemma4-e2b-litert": (11, "generation-fixture-wall-time"),
    "gemma4-vision-litert": (4, "image-understanding-fixture-wall-time"),
    "gemma4-audio-litert": (2, "speech-transcription-fixture-wall-time"),
}
SHA = re.compile(r"[a-f0-9]{64}")
def positive_number(x):
    return type(x) in (int,float) and math.isfinite(x) and x >= 0

def summarize(values):
    require(type(values) is list and len(values)>0 and all(positive_number(x) for x in values),
            "invalid observed latency")
    ordered=sorted(values)
    return {"samples":len(values),"min_ms":ordered[0],"median_ms":statistics.median(ordered),
            "p95_nearest_rank_ms":ordered[math.ceil(.95*len(values))-1],"max_ms":ordered[-1],
            "raw_ms":values}

def build(report,handoff,report_digest):
    require(SHA.fullmatch(report_digest) and handoff.get("reportSHA256")==report_digest,
            "report binding mismatch")
    require(report.get("schema")=="gateway.qualification-artifact-inventory.v1"
            and report.get("historical") is True and report.get("new_qualified_models")==0
            and report.get("production_approved") is False
            and handoff.get("schema")=="gateway.planner-historical-evidence.v1"
            and handoff.get("historical") is True and handoff.get("newQualifiedModels")==0
            and handoff.get("productionApproved") is False
            and handoff.get("sourceHead")==report.get("source_head"),"invalid evidence authority")
    canonical=report["canonical_inventory"]
    contracts={c["candidate"]:c for c in CONTRACTS}
    rows={r["candidate"]:r for r in canonical["rows"]}
    source={r["candidate"]:r for r in report["reports"]}
    projections={r["candidate"]:r for r in handoff["candidates"]}
    require(len(rows)==len(canonical["rows"])==len(projections)==len(handoff["candidates"])
            and len(source)==len(report["reports"]) and set(rows)==set(projections),
            "incomplete or duplicate inventory")
    output=[]
    for key in sorted(rows):
        r,p=rows[key],projections[key]
        require(p["evidenceState"]==r["evidence_state"] and p["sourceRun"]==r["source_run"]
                and p["sourceAttempt"]==r["source_attempt"]
                and p["canonicalCheckpoint"]==r["canonical_checkpoint"]
                and p["executionAuthorized"] is False and p["reuseEligible"] is False
                and p["physicalDeviceCertified"] is False and p["productionApproved"] is False,
                "projection identity or authority mismatch")
        metrics=[]
        if r["evidence_state"]=="artifact-fixtures-verified":
            s=source[key];c=contracts[key]
            require(s["source_run"]==r["source_run"]==c["run"]
                    and s["source_attempt"]==r["source_attempt"]==c.get("attempt",1)
                    and s["model"]==r["artifact_identity"]==c["model"]
                    and s["revision"]==r["artifact_revision"]==c["revision"],"source identity mismatch")
            receipts={q["engine"]:q for q in p["receipts"]}
            results=s["results"]
            require(len(receipts)==len(p["receipts"])==len(results)
                    and len({q["engine"] for q in results})==len(results),"incomplete engine receipts")
            for q in results:
                receipt=receipts[q["engine"]]
                require(q["state"]=="artifact-fixtures-verified" and q["candidate"]==key
                        and q["artifact_id"]==receipt["artifactId"]
                        and q["archive_sha256"]==receipt["archiveSHA256"]
                        and SHA.fullmatch(q["archive_sha256"]) and q["fixtures"]==receipt["fixtures"],
                        "measurement receipt mismatch")
                elapsed=q.get("elapsed_ms")
                timing=None
                if key in MEASURED:
                    count,scope=MEASURED[key]
                    require(type(elapsed) is list and len(elapsed)==count==q["fixtures"],
                            "missing or partial recorded timing")
                    timing={"scope":scope,**summarize(elapsed)}
                else:
                    require(elapsed is None,"unrecognized timing scope")
                storage=q.get("storage_bytes")
                cache=None
                if key.startswith("gemma4-"):
                    require(type(storage) is int and storage==2340870772
                            and q.get("runtime_version")=="0.20.1" and q.get("weight_sha256")==GDIG,
                            "storage/runtime evidence mismatch")
                    cache={"state":"integrity-verified-in-source-artifact","storage":"OPFS",
                           "verified_weight_bytes":storage,"weight_sha256":GDIG}
                else:
                    require(storage is None,"unrecognized storage measurement")
                metrics.append({"engine":q["engine"],"source_run":s["source_run"],
                                "source_attempt":s["source_attempt"],"artifact_id":q["artifact_id"],
                                "archive_sha256":q["archive_sha256"],"fixture_latency":timing,
                                "weight_storage_bytes":storage,"cache_integrity":cache,
                                "token_throughput":None,"peak_memory_bytes":None,
                                "cold_start_ms":None,"physical_device":False,
                                "performance_certified":False})
        else:
            require(r["evidence_state"]=="rejected-isolation-only" and not p["receipts"]
                    and key not in source,"unverified capability has measurement receipts")
        output.append({"candidate":key,"checkpoint":r["canonical_checkpoint"],
                       "capability":r["capability"],"evidence_state":r["evidence_state"],
                       "measurements":metrics,"performance_certified":False,
                       "admission_authorized":False})
    all_metrics=[m for r in output for m in r["measurements"]]
    return {"schema":"gateway.qualification-performance.v1","source_head":report["source_head"],
            "head":handoff["head"],"report_sha256":report_digest,"historical":True,
            "rows":output,"summary":{"capabilities":len(output),"engine_receipts":len(all_metrics),
                "timed_engine_receipts":sum(m["fixture_latency"] is not None for m in all_metrics),
                "timed_fixtures":sum(m["fixture_latency"]["samples"] for m in all_metrics if m["fixture_latency"]),
                "storage_verified_engine_receipts":sum(m["cache_integrity"] is not None for m in all_metrics),
                "physical_device_receipts":0,"memory_measured_receipts":0,"throughput_measured_receipts":0},
            "new_qualified_models":0,"production_approved":False,"execution_authorized":False}

if __name__=="__main__":
    root=Path("qualification-artifact-pilot")
    raw=(root/"report.json").read_bytes()
    require(0<len(raw)<=8_000_000,"invalid report size")
    handoff=unique_json((root/"planner-handoff.json").read_bytes())
    result=build(unique_json(raw),handoff,hashlib.sha256(raw).hexdigest())
    (root/"performance.json").write_text(__import__("json").dumps(result,indent=2)+"\n")
    print(__import__("json").dumps({"schema":result["schema"],"head":result["head"],**result["summary"],
                                     "new_qualified_models":0,"execution_authorized":False}))
