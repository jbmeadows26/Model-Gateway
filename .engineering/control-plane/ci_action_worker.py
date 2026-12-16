"""Execute bounded actions for the existing CPU qualification queue.
Only the verified historical remediation is allowed; arbitrary code changes,
paid calls, promotion and repeated model-quality attempts are forbidden.
"""
import base64
import copy
import json
import os
import sys
import time
from ci_event_router import capture, STATE, HISTORICAL
from ledger import GitHubStore, Conflict, BRANCH, SHA

CODER_JOB=148102154138
FIRST_REVIEW_JOB=148102154520
LICENSE_JOB=148106132500
LICENSE_RUN=(48246483894,"0fb2fb580bcd7194c691541733df3a48cdb4743b",1)
CANDIDATE="011ba56ee73a3fbfedb1c9a99c35c21cf97a5ef40ce4bdbb109bbeabd57c0b7d"
ACTION="smollm3-pinned-publisher-license-repair"
RUNTIME_JOB=148109597956
RUNTIME_RUN=(48247479297,"eb696e6386ac35a2d19ad396b54669f122f11ea1",1)
RUNTIME_ACTION="smollm3-native-filesystem-path-repair"

def rows(s):
    if s.get("schema")!=1 or s.get("task")!="EG94-ledger-missing-lease" or type(s.get("revision")) is not int:
        raise ValueError("invalid event state")
    e=s.get("cpuQualificationEvents",[])
    if not isinstance(e,list) or len(e)>64 or len({(x["run"],x["attempt"],x["job"]) for x in e})!=len(e):
        raise ValueError("invalid events")
    return e

def verify_event(row,verified):
    identity=(row["run"],row["attempt"],row["job"])
    matches=[e for e in verified if (e["run"],e["attempt"],e["job"])==identity]
    if len(matches)!=1 or any(row.get(k)!=v for k,v in matches[0].items() if k!="status"):
        raise ValueError("historical CI event mismatch")

def plan(s,verified,proof,identity):
    out=copy.deepcopy(s)
    events=rows(out)
    by={e["job"]:e for e in events}
    selected=False
    changed=False
    coder=by.get(CODER_JOB)
    if coder and coder["status"]=="queued":
        verify_event(coder,verified)
        if proof!={"run":HISTORICAL[0],"job":CODER_JOB,"head":HISTORICAL[1],"tests":"9/9","candidateSha256":CANDIDATE,"independentModelReviewRequired":True,"productionApproved":False}:
            raise ValueError("invalid deterministic follow-up evidence")
        coder.update(status="awaiting_independent_review",action={"kind":"replayed_actual_candidate","tests":"9/9","candidateSha256":CANDIDATE,"executedByRun":identity[0],"executedAtHead":identity[1]})
        changed=True
    first=by.get(FIRST_REVIEW_JOB)
    latest=by.get(LICENSE_JOB)
    if first and first["status"]=="queued" and latest:
        verify_event(first,verified);verify_event(latest,verified)
        first.update(status="superseded",action={"kind":"superseded_by_later_preflight_evidence","job":LICENSE_JOB})
        changed=True
    if latest and latest["status"]=="queued":
        verify_event(latest,verified)
        if latest["decision"]!="audit_preflight":
            raise ValueError("not a preflight failure")
        if "ciRemediation" in out:
            raise ValueError("remediation already reserved; no retry")
        # Claim exactly one new run for a materially corrected, pre-inference configuration.
        out["ciRemediation"]={"action":ACTION,"sourceJob":LICENSE_JOB,"sourceRun":LICENSE_RUN[0],
             "run":identity[0],"head":identity[1],"attempt":identity[2],"state":"reserved",
             "maxCorrectiveRuns":1,"qualityRetry":False,"productionApproved":False}
        latest.update(status="corrective_run_reserved",action={"kind":ACTION,"run":identity[0],"head":identity[1]})
        changed=True;selected=True
    runtime=by.get(RUNTIME_JOB)
    prior=out.get("ciRemediation")
    if (runtime and runtime["status"]=="awaiting_engineering_audit"
        and prior and prior.get("state")=="blocked" and prior.get("job")==RUNTIME_JOB
        and "ciRuntimeRemediation" not in out):
        verify_event(runtime,verified)
        if runtime["decision"]!="audit_native_execution_or_quality":
            raise ValueError("unexpected runtime failure classification")
        if selected: raise ValueError("one corrective run per dispatch")
        # Actual previous job completed integrity checks but failed at Node's 2 GiB
        # readFile limit before model generation. No quality result was scored.
        out["ciRuntimeRemediation"]={"action":RUNTIME_ACTION,"sourceJob":RUNTIME_JOB,"sourceRun":RUNTIME_RUN[0],
             "run":identity[0],"head":identity[1],"attempt":identity[2],"state":"reserved",
             "maxCorrectiveRuns":1,"qualityRetry":False,"productionApproved":False}
        runtime.setdefault("priorActions",[]).append(runtime["action"])
        runtime.update(status="corrective_run_reserved",action={"kind":RUNTIME_ACTION,"run":identity[0],"head":identity[1]})
        changed=True;selected=True
    # Do not mutate even an audit disposition without exact event evidence.
    for e in events:
        if e["status"]=="queued":
            verify_event(e,verified)
            e.update(status="awaiting_engineering_audit" if e["conclusion"]!="success" else "awaiting_independent_review",
                     action={"kind":"manual_engineering_followup_required","reason":"no approved deterministic remediation for this event"})
            changed=True
    if changed: out["revision"]+=1
    return (out if changed else None),selected

def finalize(s,verified,identity):
    out=copy.deepcopy(s);events=rows(out);changed=False
    reservation=out.get("ciRuntimeRemediation") or out.get("ciRemediation")
    if reservation and reservation.get("state")=="reserved" and (reservation["run"],reservation["head"],reservation["attempt"])==identity:
        result=next((e for e in verified if e["name"]=="cpu-reviewer-native" and (e["run"],e["head"],e["attempt"])==identity),None)
        if result is None:
            raise ValueError("missing corrective job; reservation remains blocked")
        for e in events:
            if e["job"] in (reservation["sourceJob"],result["job"]):
                if e["job"]==result["job"]: verify_event(e,verified)
                e.update(status="awaiting_independent_approval" if result["conclusion"]=="success" else "awaiting_engineering_audit",
                         action={"kind":"corrective_run_completed","job":result["job"],"conclusion":result["conclusion"],"decision":result["decision"],"automaticRetry":False})
        reservation.update(state="screen_passed" if result["conclusion"]=="success" else "blocked",
                           job=result["job"],conclusion=result["conclusion"],decision=result["decision"])
        if result["conclusion"]=="success":
            coder=next((e for e in events if e["job"]==CODER_JOB),None)
            if coder and coder["status"]=="awaiting_independent_review":
                coder["status"]="awaiting_independent_approval"
                coder["action"]["reviewScreenJob"]=result["job"]
        changed=True
    for e in events:
        if e["status"]=="queued":
            verify_event(e,verified)
            e.update(status="awaiting_independent_review" if e["conclusion"]=="success" else "awaiting_engineering_audit",
                     action={"kind":"manual_engineering_followup_required","reason":"no approved deterministic remediation for this event"})
            changed=True
    if changed: out["revision"]+=1
    return out if changed else None

def verified_for_state(api,state,identity,mode):
    """Re-fetch every newly queued event by its stored run/head/attempt.
    Only approved qualification workflows may be read; capture enforces identity.
    Historical corrective actions remain fixed and cannot be extended by queue data.
    """
    events=rows(state)
    if mode not in {"claim","finalize"}:
        raise ValueError("unknown action")
    identities=[HISTORICAL,LICENSE_RUN,RUNTIME_RUN]
    if mode=="finalize":
        identities.append(identity)
    identities.extend((e["run"],e["head"],e["attempt"]) for e in events if e["status"]=="queued")
    verified=[]
    for item in dict.fromkeys(identities):
        verified.extend(capture(api,item))
    return verified

def main():
    if os.environ.get("GITHUB_REF")!="refs/heads/engineering/control-plane" or os.environ.get("GITHUB_EVENT_NAME")!="push":
        raise ValueError("wrong workflow scope")
    mode=sys.argv[1]
    identity=(int(os.environ["GITHUB_RUN_ID"]),os.environ["GITHUB_SHA"],int(os.environ["GITHUB_RUN_ATTEMPT"]))
    if not SHA.fullmatch(identity[1]) or identity[2]!=1:
        raise ValueError("no automatic run-attempt retry")
    if mode=="typed-integration":
        # Controlled adoption is a read-only isolated dispatch. This mode
        # cannot reach the state client, retry reservations or live writes.
        if len(sys.argv)!=3 or os.environ.get("EG94_STATE_MIGRATION_READY")=="true":
            raise ValueError("isolated integration scope required")
        from typed_review_integration import execute_isolated
        if os.environ.get("GITHUB_JOB")!="typed-review-integration-authenticate" or os.environ.get("GH_TOKEN") or os.environ.get("EG94_STATE_TOKEN"):
            raise ValueError("isolated authenticated consumer required")
        result=execute_isolated(sys.argv[2],identity[0],identity[1],
                                int(os.environ["PRODUCER_ARTIFACT_ID"]),
                                os.environ["PRODUCER_ARTIFACT_DIGEST"],
                                os.environ["PRODUCER_CHALLENGE"])
        from pathlib import Path
        Path(sys.argv[2],"integration.json").write_text(json.dumps(result,indent=2)+"\n")
        print("TYPED INTEGRATION:",json.dumps(result))
        return
    from state_boundary import state_store_from_env
    api=state_store_from_env(writable=True)
    if mode=="claim":
        with open(sys.argv[2]) as f: proof=json.load(f)
    elif mode!="finalize": raise ValueError("unknown action")
    for _ in range(3):
        remote=api.request("GET",STATE+"?ref=engineering%2Fcontrol-plane-state")
        if remote.get("encoding")!="base64" or not SHA.fullmatch(remote.get("sha","")):
            raise ValueError("invalid state object")
        s=json.loads(base64.b64decode(remote["content"]))
        # Reload evidence after each CAS conflict; a new event may have arrived.
        verified=verified_for_state(api,s,identity,mode)
        if mode=="claim": updated,selected=plan(s,verified,proof,identity)
        else: updated=finalize(s,verified,identity);selected=False
        if updated is None: break
        try:
            api.request("PUT",STATE,{"branch":BRANCH,"sha":remote["sha"],"message":"EG94: execute bounded CI notification actions","content":base64.b64encode((json.dumps(updated,indent=2)+"\n").encode()).decode()})
            break
        except Conflict: time.sleep(1)
    else: raise Conflict("bounded action CAS exhausted")
    if mode=="claim":
        with open(os.environ["GITHUB_OUTPUT"],"a") as f: f.write("reviewer_retry="+str(selected).lower()+"\n")
    print("CI ACTION EXECUTED:",json.dumps({"mode":mode,"run":identity[0],"reservedCorrectiveRun":selected,"stateChanged":updated is not None,"revision":updated["revision"] if updated else s["revision"]}))
if __name__=="__main__": main()
