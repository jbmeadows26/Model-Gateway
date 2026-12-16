"""Resolve recorded pilot audit with exact historical evidence and trusted deterministic repair."""
import base64
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from ledger import GitHubStore, SHA, BRANCH, URL
from ledger_patch_guard import validate_ledger_patch
from pilot_disposition import capture, HISTORICAL, STATE

HERE=Path(__file__).resolve().parent
AUDIT=json.loads((HERE/"audit-disposition.json").read_text())
def run_suite(work, source):
    (work/"ledger.py").write_text(source)
    return subprocess.run([sys.executable,"-B","-m","unittest","-v","test_ledger","ledger_regression"],cwd=work,env={"PATH":os.environ["PATH"]},capture_output=True,text=True,timeout=30)

def main():
    if os.environ.get("GITHUB_REF")!="refs/heads/engineering/control-plane":
        raise ValueError("wrong branch")
    from state_boundary import state_store_from_env
    api=state_store_from_env(writable=True)
    actual=capture(api,*HISTORICAL)
    if actual["decision"]!="audit_acceptance_failure" or actual["job"]!=AUDIT["sourceJob"] or actual["head"]!=AUDIT["sourceHead"]:
        raise ValueError("recorded failure mismatch")
    old=api.request("GET",URL.replace("control-plane-state.json","control-plane/ledger.py")+"?ref="+HISTORICAL[1])
    if old.get("encoding")!="base64" or not SHA.fullmatch(old.get("sha","")):
        raise ValueError("historical source unavailable")
    original=base64.b64decode(old["content"]).decode()
    corrected=(HERE/"ledger.py").read_text()
    validate_ledger_patch(original,corrected)
    with tempfile.TemporaryDirectory(prefix="eg94-audit-") as temp:
        work=Path(temp)
        for f in ("probe.py","test_ledger.py","ledger_regression.py"):
            shutil.copyfile(HERE/f,work/f)
        before=run_suite(work,original)
        after=run_suite(work,corrected)
        if before.returncode!=1 or "FAILED (failures=1)" not in before.stderr or "Ran 6 tests" not in before.stderr or "test_missing_lease_is_rejected" not in before.stderr:
            raise ValueError("historical defect not reproduced")
        if after.returncode!=0 or "Ran 6 tests" not in after.stderr or not after.stderr.rstrip().endswith("OK"):
            raise ValueError("unchanged regression failed")
    result={"failedRun":actual["run"],"failedJob":actual["job"],"failedHead":actual["head"],"repairHead":os.environ["GITHUB_SHA"],"repairSha256":hashlib.sha256(corrected.encode()).hexdigest(),"tests":"6/6","baseline":"1 expected failure","modelPromotion":False,"modelRetry":False,"repairOrigin":"engineering-authored","independentApprovalRequired":True}
    remote=api.request("GET",STATE+"?ref=engineering%2Fcontrol-plane-state")
    if remote.get("encoding")!="base64" or not SHA.fullmatch(remote.get("sha","")):
        raise ValueError("invalid persisted pilot disposition")
    state=json.loads(base64.b64decode(remote["content"]))
    if (state.get("schema")!=1 or state.get("task")!=AUDIT["assignment"]
        or type(state.get("revision")) is not int or state.get("outcome")!=actual):
        raise ValueError("historical rejection was not preserved")
    if state.get("repair")!=result:
        if state.get("repair") is not None:
            raise ValueError("prior repair evidence already recorded")
        updated={**state,"revision":state["revision"]+1,"repair":result}
        api.request("PUT",STATE,{"branch":BRANCH,"sha":remote["sha"],
            "message":"EG94: persist verified deterministic audit repair; model rejection unchanged",
            "content":base64.b64encode((json.dumps(updated,indent=2)+"\n").encode()).decode()})
    print("AUDIT REPAIR PASS:",json.dumps(result))
if __name__=="__main__": main()
