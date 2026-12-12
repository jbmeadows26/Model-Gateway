"""Persist actual local-engineering outcome; never promote or retry failed quality."""
import base64
import json
import os
import re
from ledger import GitHubStore, BRANCH, URL, REPO, SHA

BASE="https://api.github.com/repos/"+REPO
PATH=".github/workflows/eg94-control-plane.yml"
STATE=URL.replace("control-plane-state.json","control-plane-pilot-disposition.json")
TASK="EG94-ledger-missing-lease"
STEPS=("Generate real engineering candidate using qualified Qwen worker",
       "Independent Gemma review of actual candidate",
       "Verify unchanged real defect tests and model review")
HISTORICAL=(48230909327,"88e000707e664babe143e73d2d07ca1c15908d09",1)

def classify(job):
    if job.get("status")!="completed":
        raise ValueError("job not terminal")
    steps=job.get("steps",[])
    by={}
    for s in steps:
        if s["name"] in STEPS:
            if s["name"] in by:
                raise ValueError("duplicate required step")
            by[s["name"]]=s.get("conclusion")
    if job.get("conclusion")=="success":
        if any(by.get(x)!="success" for x in STEPS):
            raise ValueError("incomplete success evidence")
        return "independent_approval_required"
    if job.get("conclusion")=="failure" and by.get(STEPS[2])=="failure":
        return "audit_acceptance_failure"
    return "audit_execution_failure"

def capture(api,run_id,head,attempt):
    if not SHA.fullmatch(head) or type(run_id) is not int or type(attempt) is not int or min(run_id,attempt)<1:
        raise ValueError("invalid run identity")
    r=api.request("GET",BASE+"/actions/runs/"+str(run_id))
    if (r.get("id")!=run_id or r.get("head_sha")!=head or r.get("run_attempt")!=attempt
        or r.get("head_branch")!="engineering/control-plane" or r.get("event")!="push"
        or r.get("path","").split("@")[0]!=PATH or r.get("repository",{}).get("full_name")!=REPO):
        raise ValueError("run evidence identity mismatch")
    j=api.request("GET",BASE+"/actions/runs/"+str(run_id)+"/jobs?filter=latest&per_page=100")
    rows=j.get("jobs",[])
    if j.get("total_count")!=len(rows) or len(rows)>100:
        raise ValueError("incomplete job coverage")
    matches=[x for x in rows if x.get("name")=="existing-model-engineering"]
    if len(matches)!=1 or matches[0].get("head_sha")!=head:
        raise ValueError("missing exact-head local engineering job")
    job=matches[0]
    return {"run":run_id,"attempt":attempt,"head":head,"job":job["id"],
            "conclusion":job.get("conclusion"),"decision":classify(job),
            "verified":False,"automatic_retry":False}

def transition(s,outcome):
    if s.get("schema")!=1 or s.get("task")!=TASK or type(s.get("revision")) is not int or s["revision"]<0 or "outcome" not in s:
        raise ValueError("invalid disposition")
    old=s["outcome"]
    if old is not None:
        if old==outcome:
            return None
        if (outcome["run"],outcome["attempt"])<=(old["run"],old["attempt"]):
            raise ValueError("stale or conflicting outcome")
    return {**s,"revision":s["revision"]+1,"outcome":outcome}

def main():
    if os.environ.get("GITHUB_REF")!="refs/heads/engineering/control-plane" or os.environ.get("GITHUB_EVENT_NAME")!="push":
        raise ValueError("wrong workflow scope")
    event=json.load(open(os.environ["GITHUB_EVENT_PATH"]))
    message=event["head_commit"]["message"]
    if "[eg94-finalize]" in message and "[eg94-existing-models]" not in message:
        identity=HISTORICAL
    elif "[eg94-existing-models]" in message and "[eg94-finalize]" not in message:
        identity=(int(os.environ["GITHUB_RUN_ID"]),os.environ["GITHUB_SHA"],int(os.environ["GITHUB_RUN_ATTEMPT"]))
    else:
        raise ValueError("ambiguous disposition trigger")
    from state_boundary import state_store_from_env
    api=state_store_from_env(writable=True)
    result=capture(api,*identity)
    remote=api.request("GET",STATE+"?ref=engineering%2Fcontrol-plane-state")
    if remote.get("encoding")!="base64" or not SHA.fullmatch(remote.get("sha","")):
        raise ValueError("invalid remote disposition")
    previous=json.loads(base64.b64decode(remote["content"]))
    updated=transition(previous,result)
    if updated is not None:
        api.request("PUT",STATE,{"branch":BRANCH,"sha":remote["sha"],"message":"EG94: record actual pilot outcome",
            "content":base64.b64encode((json.dumps(updated,indent=2)+"\n").encode()).decode()})
    print("AUTOMATED DISPOSITION:",json.dumps(result))
    print("No acceptance promotion, retry, merge, production write or hosted inference.")

if __name__=="__main__":
    main()
