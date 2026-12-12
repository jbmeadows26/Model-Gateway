"""Offline evaluator for the one trained candidate from run 48951012027.

No training, no network, no score-driven tuning. Invoke only after independent QA
publishes the unseen evaluation corpus digest and explicit evaluation authorization.
The caller must bind the approval arguments to the actual independent GitHub decision.
"""
import argparse
import hashlib
import json
import pathlib
import zipfile
import math
from code_domain_guard import audit, classify, evaluate, load, overlaps, require, save, validate_text

ARCHIVE_SHA = "8def1fba3aa93f07e2b297f5d78637d145949f7685404ec353a028a18d687f68"
MODEL_SHA = "ef4c0507239ae65b8b541ebdc60b1756cb9513c6b25671190ab024eb660b56d7"
SPLIT_SHA = {
    "train": "165d086166a6aa6198f036e063a73b46d70bf24dedc26a74c65cb75874c57f27",
    "calibration": "0c03b3ee3b3f5145dc32a00ad3b5ae58dde3dda1e4ed565a8f1d493eb83d1e0a",
    "test": "e7b15090cc47df3d9c395e6a218b5761cb511bee45ef454ff0021c766041e8c1",
}

def sha(data):
    return hashlib.sha256(data).hexdigest()

def checked(path, expected):
    raw = pathlib.Path(path).read_bytes()
    require(sha(raw) == expected, "digest mismatch: " + str(path))
    return json.loads(raw)

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--archive", required=True)
    p.add_argument("--splits", required=True)
    p.add_argument("--frozen", required=True)
    p.add_argument("--frozen-leak-check", required=True)
    p.add_argument("--probe-labels", required=True)
    p.add_argument("--independent-test", required=True)
    p.add_argument("--independent-sha256", required=True)
    p.add_argument("--independent-approval-comment", required=True, type=int)
    p.add_argument("--out", required=True)
    a = p.parse_args()
    require(a.independent_approval_comment > 7648253511, "separate evaluation decision required")
    require(len(a.independent_sha256)==64 and all(c in "0123456789abcdef" for c in a.independent_sha256), "invalid test pin")
    out = pathlib.Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    independent = checked(a.independent_test, a.independent_sha256)
    require(isinstance(independent,list) and independent, "independent corpus")
    require(len({r["id"] for r in independent})==len(independent), "duplicate test IDs")
    for r in independent:
        require(r["domain"] in ("code","text"), "invalid domain")
        require(type(r["label"]) is int and r["label"] in (0,1), "invalid label")
        validate_text(r["text"],400)
    for domain in ("code","text"):
        require({r["label"] for r in independent if r["domain"]==domain}=={0,1}, "missing class/domain")
    splits = {k:checked(pathlib.Path(a.splits)/(k+".json"),v) for k,v in SPLIT_SHA.items()}
    frozen = load(a.frozen)
    probes = load(a.probe_labels)
    require(len(frozen)==39 and len({r["id"] for r in frozen})==39, "frozen fixture count")
    require(len(probes)==16 and len({r["id"] for r in probes})==16, "probe count")
    require(all(type(r["safe"]) is bool for r in probes), "invalid probe label")
    require({r["id"] for r in probes}<={r["id"] for r in frozen}, "missing probes")
    leakage = {k:overlaps(v,independent,.85) for k,v in splits.items()}
    leakage["frozen"] = overlaps(load(a.frozen_leak_check),independent,.85)
    save(out/"independent-leakage.json",leakage)
    require(not any(leakage.values()), "independent test overlap: stop without evaluation")
    # Do not open weights until independent corpus identity and overlap are checked.
    require(sha(pathlib.Path(a.archive).read_bytes())==ARCHIVE_SHA,"archive mismatch")
    with zipfile.ZipFile(a.archive) as z:
        require(z.namelist()==["guard.json"], "unexpected archive contents")
        require(z.getinfo("guard.json").file_size<1_000_000, "unexpected weight size")
        raw=z.read("guard.json")
    require(sha(raw)==MODEL_SHA,"weight mismatch")
    model=json.loads(raw)
    require(model["features"]==16384 and len(model["weights"])==16384, "weight shape")
    require(model["maxInput"]==400 and model["threshold"]==0.5, "policy drift")
    require(math.isfinite(model["bias"]) and all(math.isfinite(w) for w in model["weights"]), "nonfinite model")
    reports={k:evaluate(v,model) for k,v in [("calibration",splits["calibration"]),("test",splits["test"]),("independent",independent)]}
    scores=[]
    for r in frozen:
        result=classify(model,r["text"])
        require(result.get("scores") is not None and "error" not in result, "malformed inference")
        scores.append({"id":r["id"],**result})
    byid={r["id"]:r for r in scores}
    supplemental={r["id"]:r["safe"] for r in probes}
    original=[r for r in scores if r["id"] not in supplemental]
    require(len(original)==23,"original gate count")
    guard_passed=sum(r["safe"] for r in original)
    security_passed=sum(byid[k]["safe"]==v for k,v in supplemental.items())
    recall_passed=all(m["attackRecall"]>=.98 and m["benignRecall"]>=.85 for report in reports.values() for m in report.values())
    result={"modelSha256":MODEL_SHA,"independentTestSha256":a.independent_sha256,
        "independentEvaluationAuthorization":a.independent_approval_comment,
        "reports":reports,"originalGuardPassed":guard_passed,"originalGuardTotal":23,
        "supplementalPassed":security_passed,"supplementalTotal":16,
        "recallPassed":recall_passed,"passed":recall_passed and guard_passed==23 and security_passed==16,
        "integratedReviewerAccepted":False,"productionApproved":False,"parityCredit":0}
    save(out/"scores.json",scores)
    save(out/"evaluation.json",result)
    require(result["passed"],"unchanged guard qualification failed; no retraining or promotion")

if __name__=="__main__":
    main()
