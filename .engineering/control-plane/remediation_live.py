"""Event-triggered, deterministic replay of the known EG94 CI correction.

Not a general-purpose AI repair agent. It uses a fixed historical GitHub
failure and a previously reviewed agent-generated patch, in a temp directory.
No credentials, network calls from candidate code, or repository writes.
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from evidence import BASE, BRANCH, WORKFLOW, REPO, run_evidence
from ledger import GitHubStore
from patch_guard import validate_patch
from remediation import route

HERE=Path(__file__).resolve().parent
FAILED_RUN=48221324479
FAILED_HEAD="a07aa6a57a3e04a3f3e57ecf432ca0c25c500a81"
FIX_RUN=48222575011
FIX_HEAD="f88294433cf8d6d30a2c2967bd4c2c33aaebb61d"
FIX_HASH="6700c8f35c044a14ae61c7ee71cf3c37205858486a958cb88075a2987d655abf"

def failure_record(api):
    r=api.request("GET",BASE+"/actions/runs/"+str(FAILED_RUN))
    if (r.get("id")!=FAILED_RUN or r.get("head_sha")!=FAILED_HEAD
        or r.get("head_branch")!=BRANCH or r.get("event")!="push"
        or r.get("path","").split("@")[0]!=WORKFLOW
        or r.get("status")!="completed" or r.get("conclusion")!="failure"
        or r.get("repository",{}).get("full_name")!=REPO
        or r.get("run_attempt")!=1):
        raise ValueError("known failure identity mismatch")
    j=api.request("GET",BASE+"/actions/runs/"+str(FAILED_RUN)+"/jobs?filter=latest&per_page=100")
    rows=j.get("jobs",[])
    if j.get("total_count")!=len(rows) or len(rows)>100:
        raise ValueError("incomplete failure evidence")
    found=[x for x in rows if x.get("name")=="coding-pilot"]
    if len(found)!=1 or found[0].get("head_sha")!=FAILED_HEAD or found[0].get("conclusion")!="failure" or found[0].get("status")!="completed":
        raise ValueError("expected job failure missing")
    decision=route("completed","failure","coding-pilot",1)
    if decision!="queue_correction":
        raise ValueError("unexpected route")
    return {"run":FAILED_RUN,"job":found[0]["id"],"decision":decision}

def execute_known_fix():
    original=(HERE/"pilot_baseline.py").read_text()
    candidate=(HERE/"queue.py").read_text()
    validate_patch(original,candidate)
    digest=hashlib.sha256(candidate.encode()).hexdigest()
    if digest!=FIX_HASH:
        raise ValueError("known candidate digest mismatch")
    with tempfile.TemporaryDirectory(prefix="eg94-remediation-") as path:
        work=Path(path)
        for n in ("probe.py","test_policy.py","pilot_regression.py"):
            shutil.copyfile(HERE/n,work/n)
        # Trusted baseline and structurally constrained candidate only. No
        # arbitrary model output is ever executed here.
        def check(source):
            (work/"queue.py").write_text(source)
            return subprocess.run([sys.executable,"-B","-m","unittest","-v","test_policy","pilot_regression"],
                cwd=work,env={"PATH":os.environ.get("PATH","")},capture_output=True,text=True,timeout=30)
        old=check(original)
        if old.returncode!=1 or "FAILED (failures=3)" not in old.stderr or "Ran 8 tests" not in old.stderr:
            raise ValueError("baseline not reproduced")
        new=check(candidate)
        if new.returncode or "Ran 8 tests" not in new.stderr or not new.stderr.rstrip().endswith("OK"):
            raise ValueError("known correction failed verification")
    return {"baseline":"3 expected failing subcases","verification":"8/8 unchanged tests","candidate_sha256":digest,"repository_writes":0,"inference_requests":0}

def main():
    api=GitHubStore(os.environ.pop("GH_TOKEN",""))
    print("REMEDIATION TRIGGER:",json.dumps(failure_record(api)))
    print("FIX PROVENANCE:",json.dumps(run_evidence(api,FIX_RUN,FIX_HEAD,("unit","coding-pilot"))))
    print("REMEDIATION PASS:",json.dumps(execute_known_fix()))
    print("Disposition: independent approval required before general unattended execution")

if __name__=="__main__":
    main()
