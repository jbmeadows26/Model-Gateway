"""Independent exact-head artifact verification for ranking and specialist capabilities.
No new inference, no qualification promotion; all missing adapters remain explicit.
"""
import json, os
from pathlib import Path
from artifact_pilot import (HEAD, ENGINES, BGE, STEP, CASES, api, complete,
    validate_run, validate_artifact, select, download, require)

ALT = {"accounting": 1, "networking": 2, "cooking": 0}
HOLDOUT = CASES | {"heldout-paraphrase": 0}
CONTRACTS = [
    BGE,
    dict(candidate="e5-private-retrieval",run=48020493747,model="Xenova/e5-small-v2",
         revision="02af79985278377e65c724a76275707cb0333c70",step=STEP,cases=ALT,dimensions=384),
    dict(candidate="minilm-private-retrieval",run=48020493616,model="Xenova/all-MiniLM-L6-v2",
         revision="751bff37182d3f1213fa05d7196b954e230abad9",step=STEP,cases=HOLDOUT,dimensions=384),
    dict(candidate="nomic-private-retrieval",run=48020494447,model="nomic-ai/nomic-embed-text-v1.5",
         revision="d2b69e1ef22de7e4c571959be752fc77c2383fec",step=STEP,cases=ALT,dimensions=768,timed=True),
    dict(candidate="msmarco-private-reranking",run=48020500146,model="cross-encoder/ms-marco-MiniLM-L6-v2",
         revision="233902d25c440f23af6f7d6e94d2946bac0bee0a",
         step="Stage pinned model and run actual offline reranking",cases=HOLDOUT,dimensions=None),
]

CONTRACTS.extend(json.loads(Path(__file__).with_name('specialist-contracts.json').read_text()))
from extended import CONTRACTS as EXTENDED, validate_extended
CONTRACTS.extend(EXTENDED)

def aggregate_inventory(registry, reports):
    """Evidence coverage only: never substitutes for a qualification gate."""
    keys = set(registry["candidates"])
    require(len({c["candidate"] for c in CONTRACTS}) == len(CONTRACTS)
            and {c["candidate"] for c in CONTRACTS} <= keys, "candidate registry mismatch")
    rows = []
    for key in sorted(keys):
        matches = [r for r in reports if r["candidate"] == key]
        if not matches:
            state = "adapter-missing"
        elif len(matches) != 1:
            state = "ambiguous"
        else:
            engines = matches[0]["results"]
            expected_engines = next((set(c.get("engines",ENGINES)) for c in CONTRACTS if c["candidate"]==key),set(ENGINES))
            state = ("artifact-fixtures-verified" if len(engines) == len(expected_engines)
                     and {r["engine"] for r in engines} == expected_engines)
                     and all(r["state"] == "artifact-fixtures-verified" for r in engines)
                     else "blocked")
        rows.append({"candidate":key,"state":state})
    return rows

def main():
    token = os.environ["GITHUB_TOKEN"]
    registry = json.loads(Path("governance/isolated-qualification.json").read_text())
    reports = []
    for c in CONTRACTS:
        key, run = c["candidate"], c["run"]
        attempt = c.get("attempt", 1)
        results = []
        try:
            jobs = complete(api(f"/actions/runs/{run}/attempts/{attempt}/jobs?per_page=100", token),"jobs")
            validate_run(api(f"/actions/runs/{run}", token), jobs, c)
            artifacts = complete(api(f"/actions/runs/{run}/artifacts?per_page=100",token),"artifacts")
            for engine in c.get("engines",ENGINES):
                try:
                    meta = select(artifacts, c.get("artifact",key + "-" + engine))
                    from artifact_pilot import verify_upload_window
                    verify_upload_window(meta, select(jobs, "candidate" if c.get("desktop") else f"candidate ({engine})"))
                    validator = validate_extended if c in EXTENDED else validate_artifact
                    results.append(validator(meta, download(meta["id"], token), engine, c))
                except Exception as exc:
                    results.append({"engine":engine,"state":"blocked","error_class":type(exc).__name__})
        except Exception as exc:
            results = [{"engine":e,"state":"blocked","error_class":type(exc).__name__} for e in c.get("engines",ENGINES)]
        reports.append({"candidate":key,"source_run":run,"source_attempt":attempt,
                        "model":c["model"],"revision":c["revision"],"results":results,
                        "license_provenance":"not-established-by-legacy-payload",
                        "qualification":"not-determined"})
    coverage = aggregate_inventory(registry, reports)
    from canonical import REJECTIONS, verify_isolation, inventory
    isolation = []
    for key, (run, _, _) in REJECTIONS.items():
        try:
            isolation.append(verify_isolation(key, api(f"/actions/runs/{run}",token),
                 complete(api(f"/actions/runs/{run}/attempts/1/jobs?per_page=100",token),"jobs")))
        except Exception as exc:
            isolation.append({"candidate":key,"state":"isolation-unverified","error_class":type(exc).__name__})
    canonical = inventory(registry,coverage,reports,isolation)
    report = {"schema":"gateway.qualification-artifact-inventory.v1",
              "source_head":HEAD,"historical":True,"reports":reports,"registry_coverage":coverage,
              "canonical_inventory":canonical,"rejected_isolation":isolation,
              "new_qualified_models":0,"production_approved":False,"physical_device_certified":False,
              "limits":["Legacy retrieval scores are not raw embedding vectors. No fresh inference.",
                        "Legacy evidence lacks complete weight/runtime hashes and redistribution provenance.",
                        "Missing adapters are outstanding; no qualification or release claim.",
                        "Nomic elapsed_ms is observed fixture wall time, not token throughput."]}
    path = Path("qualification-artifact-pilot")
    path.mkdir(exist_ok=True)
    (path / "report.json").write_text(json.dumps(report,indent=2)+"\n")
    print(json.dumps(report))
    require(all(r["state"] == "artifact-fixtures-verified" for x in reports for r in x["results"]),
            "one or more implemented artifact adapters failed")
    require(all(x["state"]=="rejected-isolation-only" for x in isolation), "isolation audit incomplete")

if __name__ == "__main__":
    main()
