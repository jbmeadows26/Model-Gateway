"""GitHub-native terminal event consumer; no secrets, inference or source writes.
A terminal job schedules a bounded administrative action, not a model promotion.
"""
import base64
import json
import os
import time
from ledger import GitHubStore, Conflict, SHA, BRANCH, REPO, API_BASE, URL

STATE=URL.replace("control-plane-state.json","control-plane-pilot-disposition.json")
PATH=".github/workflows/eg94-parallel-qualification.yml"
HISTORICAL=(48245295379,"b4c4b3f37fbd4b4789f05b0171df8dfdc154d647",1)
STEPS={
 "cpu-coder-native":("Stage locked tooling and hash-verified model without passing any credentials","Genuine offline inference with no credentials or repository write access","Independently verify actual native candidate against historical real defect"),
 "cpu-reviewer-native":("Verify official model, exact weights, frozen controls and locked runtime","Execute genuine independent offline model review without repository or credential access","Regrade raw native results with original frozen scorer")
}
def classify(job):
    name=job["name"]
    required=STEPS[name]
    if job.get("status")!="completed":
        raise ValueError("nonterminal job")
    conclusion=job.get("conclusion")
    if conclusion=="skipped":
        return None
    steps={}
    for s in job.get("steps",[]):
        if s.get("name") in required:
            if s["name"] in steps: raise ValueError("duplicate required step")
            steps[s["name"]]=s.get("conclusion")
    if conclusion=="success":
        if any(steps.get(x)!="success" for x in required):
            raise ValueError("incomplete success evidence")
        decision="independent_review_required" if name=="cpu-coder-native" else "actual_candidate_review_required"
    elif conclusion=="failure" and steps.get(required[0])=="failure":
        decision="audit_preflight"
    elif conclusion=="failure" and steps.get(required[1])=="failure":
        decision="audit_native_execution_or_quality"
    elif conclusion=="failure" and steps.get(required[2])=="failure":
        decision="audit_acceptance_failure"
    else:
        decision="audit_execution_failure"
    return {"conclusion":conclusion,"decision":decision,"failedSteps":[x for x in required if steps.get(x)=="failure"],
            "automaticRetry":False,"promotion":False,"actionRequired":"engineering","status":"queued"}

def capture(api,identity):
    run,head,attempt=identity
    if type(run) is not int or type(attempt) is not int or min(run,attempt)<1 or not SHA.fullmatch(head):
        raise ValueError("invalid run identity")
    r=api.request("GET",API_BASE+"/actions/runs/"+str(run))
    if (r.get("id")!=run or r.get("head_sha")!=head or r.get("run_attempt")!=attempt
        or r.get("head_branch")!="engineering/control-plane" or r.get("event")!="push"
        or r.get("path","").split("@")[0]!=PATH or r.get("repository",{}).get("full_name")!=REPO
        or r.get("head_repository",{}).get("full_name")!=REPO):
        raise ValueError("run identity mismatch")
    j=api.request("GET",API_BASE+"/actions/runs/"+str(run)+"/jobs?filter=latest&per_page=100")
    rows=j.get("jobs",[])
    if not isinstance(rows,list) or not rows or j.get("total_count")!=len(rows) or len(rows)>100:
        raise ValueError("incomplete jobs")
    if any(type(x.get("id")) is not int or x["id"]<1 or x.get("run_id")!=run
           or x.get("run_attempt")!=attempt or x.get("head_sha")!=head for x in rows):
        raise ValueError("job identity mismatch")
    if len({x["id"] for x in rows})!=len(rows):
        raise ValueError("duplicate job identity")
    events=[]
    for name in STEPS:
        hits=[x for x in rows if x.get("name")==name]
        if len(hits)!=1 or hits[0].get("head_sha")!=head:
            raise ValueError("missing exact-head qualification job")
        result=classify(hits[0])
        if result is not None:
            events.append({"run":run,"attempt":attempt,"head":head,"job":hits[0]["id"],"name":name,**result})
    return events

def merge(s,events):
    if s.get("schema")!=1 or s.get("task")!="EG94-ledger-missing-lease" or type(s.get("revision")) is not int:
        raise ValueError("invalid disposition state")
    old=s.get("cpuQualificationEvents",[])
    if not isinstance(old,list) or len(old)>64:
        raise ValueError("event queue needs audit")
    index={(x["run"],x["attempt"],x["job"]):x for x in old}
    if len(index)!=len(old): raise ValueError("duplicate stored event")
    fresh=[]
    for e in events:
        key=(e["run"],e["attempt"],e["job"])
        if key in index:
            # Status can be advanced by authorized subsequent evidence only.
            if any(index[key].get(k)!=e[k] for k in e if k!="status"):
                raise ValueError("conflicting event")
        else:
            index[key]=e;fresh.append(e)
    if not fresh: return None
    if len(old)+len(fresh)>64: raise ValueError("queue capacity requires audit")
    return {**s,"revision":s["revision"]+1,"cpuQualificationEvents":old+fresh}

def main():
    if os.environ.get("GITHUB_REF")!="refs/heads/engineering/control-plane" or os.environ.get("GITHUB_EVENT_NAME")!="push":
        raise ValueError("incorrect branch")
    with open(os.environ["GITHUB_EVENT_PATH"]) as f: message=json.load(f)["head_commit"]["message"]
    identity=(int(os.environ["GITHUB_RUN_ID"]),os.environ["GITHUB_SHA"],int(os.environ["GITHUB_RUN_ATTEMPT"]))
    from state_boundary import state_store_from_env
    api=state_store_from_env(writable=True)
    events=[]
    if "[eg94-ci-replay]" in message: events+=capture(api,HISTORICAL)
    if any(marker in message for marker in ("[eg94-cpu-coder]","[eg94-cpu-reviewer]","[eg94-action-worker]")): events+=capture(api,identity)
    if not events: raise ValueError("no actionable CI events")
    for _ in range(3):
        r=api.request("GET",STATE+"?ref=engineering%2Fcontrol-plane-state")
        if r.get("encoding")!="base64" or not SHA.fullmatch(r.get("sha","")): raise ValueError("invalid state object")
        s=json.loads(base64.b64decode(r["content"]))
        updated=merge(s,events)
        if updated is None: break
        try:
            api.request("PUT",STATE,{"branch":BRANCH,"sha":r["sha"],"message":"EG94: enqueue verified terminal CI events","content":base64.b64encode((json.dumps(updated,indent=2)+"\n").encode()).decode()})
            break
        except Conflict:
            time.sleep(1)
    else: raise Conflict("bounded CI event CAS exhausted")
    for e in events: print("CI ACTION QUEUED:",json.dumps(e))
    print("No model promotion or retry; engineering action queue persisted.")

if __name__=="__main__": main()
