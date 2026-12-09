"""Trusted verifier: never execute unrestricted model text; preserve failed evidence."""
import ast
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from ledger_patch_guard import validate_ledger_patch

HERE=Path(__file__).resolve().parent
SPEC=json.loads((HERE/"local-engineering.json").read_text())

def evidence(path, role):
    d=json.loads(Path(path).read_text())
    s=SPEC[role]
    if (d.get("passed") is not True or d.get("model")!=s["model"]
        or d.get("revision")!=s["revision"] or d.get("source")!=s["source"]
        or d.get("head")!=os.environ["GITHUB_SHA"] or d.get("externalRequests")!=[]
        or d.get("installation") is not True):
        raise ValueError("model execution evidence mismatch")
    return d

def candidate_from_answer(original,answer):
    if not isinstance(answer,str) or len(answer)>500:
        raise ValueError("invalid candidate output")
    # Accept a single Python statement only. No prose, fences or extra code.
    raw=answer.strip()
    tree=ast.parse(raw)
    if len(tree.body)!=1 or not isinstance(tree.body[0],ast.If):
        raise ValueError("candidate outside requested statement")
    anchor="def validate(s):\n"
    if original.count(anchor)!=1:
        raise ValueError("baseline drift")
    candidate=original.replace(anchor,anchor+"\n".join("    "+x for x in raw.splitlines())+"\n")
    validate_ledger_patch(original,candidate)
    return candidate

def main():
    draft=evidence(sys.argv[1],"coder")
    review=evidence(sys.argv[2],"reviewer")
    if draft["model"]==review["model"]:
        raise ValueError("independence violated")
    rows=review["outputs"]
    if [x["id"] for x in rows]!=["negative","positive","candidate"]:
        raise ValueError("incomplete review")
    verdicts=[x["answer"].strip() for x in rows]
    if verdicts!=["NO","YES","YES"]:
        raise ValueError("independent model review gate failed: "+repr(verdicts))
    original=(HERE/"ledger.py").read_text()
    answer=draft["outputs"][0]["answer"]
    candidate=candidate_from_answer(original,answer)
    with tempfile.TemporaryDirectory(prefix="eg94-verified-") as d:
        work=Path(d)
        for f in ("probe.py","test_ledger.py","ledger_regression.py"):
            shutil.copyfile(HERE/f,work/f)
        def run(src):
            (work/"ledger.py").write_text(src)
            return subprocess.run([sys.executable,"-B","-m","unittest","-v","test_ledger","ledger_regression"],cwd=work,env={"PATH":os.environ["PATH"]},capture_output=True,text=True,timeout=30)
        baseline=run(original)
        if baseline.returncode!=1 or "FAILED (failures=1)" not in baseline.stderr or "Ran 6 tests" not in baseline.stderr:
            raise ValueError("baseline defect not reproduced")
        corrected=run(candidate)
        if corrected.returncode or "Ran 6 tests" not in corrected.stderr or not corrected.stderr.rstrip().endswith("OK"):
            raise ValueError("candidate failed unchanged tests")
    print("LOCAL ENGINEERING PASS:",json.dumps({"candidateSha256":hashlib.sha256(candidate.encode()).hexdigest(),"draft":answer,"review":verdicts,"tests":"6/6","hostedInferenceRequests":0,"humanApprovalRequired":True,"repositoryWrites":0}))
if __name__=="__main__":
    main()
