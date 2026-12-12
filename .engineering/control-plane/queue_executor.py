"""Bounded live dispatch of the existing EG94 administrative queue.
Only the state branch is written. No model, inference, source edit, merge or deployment.
"""
import copy
import json
import os
import time
from urllib.parse import quote
from ledger import GitHubStore,REPO,SHA,MAX_ATTEMPTS,validate,plan,claim,expire,Conflict
from evidence import independent_review

BASE="https://api.github.com/repos/"+REPO
SCOPE={"EG94-credential-isolation","EG94-security-audit","EG94-event-routing"}

def current_jobs(api,run,head,attempt):
    if (type(run) is not int or type(attempt) is not int or min(run,attempt)<1
        or not isinstance(head,str) or not SHA.fullmatch(head)):
        raise ValueError("invalid qualification identity")
    r=api.request("GET",BASE+"/actions/runs/"+str(run))
    if (r.get("id")!=run or r.get("head_sha")!=head or r.get("run_attempt")!=attempt
        or r.get("head_branch")!="engineering/control-plane" or r.get("event")!="push"
        or r.get("path","").split("@")[0]!=".github/workflows/eg94-control-plane.yml"
        or r.get("repository",{}).get("full_name")!=REPO
        or r.get("head_repository",{}).get("full_name")!=REPO):
        raise ValueError("wrong qualification run")
    j=api.request("GET",BASE+"/actions/runs/"+str(run)+"/jobs?filter=latest&per_page=100")
    jobs=j.get("jobs",[])
    if not isinstance(jobs,list) or not jobs or j.get("total_count")!=len(jobs) or len(jobs)>100:
        raise ValueError("incomplete jobs")
    # The current dispatch job and unrelated jobs may still be running.
    # Required credential jobs must separately be completed and successful.
    if any(not isinstance(x,dict) or type(x.get("id")) is not int or x["id"]<1
           or x.get("run_id")!=run or x.get("run_attempt")!=attempt
           or x.get("head_sha")!=head for x in jobs):
        raise ValueError("qualification job identity mismatch")
    if len({x["id"] for x in jobs})!=len(jobs):
        raise ValueError("duplicate qualification job identity")
    return jobs

def credentials(api,jobs,head):
    result={"decision":"audit","reason":"credential isolation not verified","head":head}
    required=("credential-negative","credential-positive")
    for name in required:
        hits=[j for j in jobs if j.get("name")==name]
        if len(hits)!=1 or hits[0].get("head_sha")!=head or hits[0].get("status")!="completed" or hits[0].get("conclusion")!="success":
            return result
        result[name]=hits[0]["id"]
    env=BASE+"/environments/engineering-automation"
    try:
        policy=api.request("GET",env)
        if policy.get("name")!="engineering-automation":
            raise ValueError("wrong environment")
        cfg=policy.get("deployment_branch_policy") or {}
        if cfg.get("custom_branch_policies") is not True or cfg.get("protected_branches") is not False:
            raise ValueError("branch policy not exclusive")
        if policy.get("can_admins_bypass") is not False:
            raise ValueError("admin bypass prevention not verified")
        rules=api.request("GET",env+"/deployment-branch-policies?per_page=100")
        rows=rules.get("branch_policies",[])
        if rules.get("total_count")!=1 or len(rows)!=1 or rows[0].get("name")!="engineering/control-plane" or rows[0].get("type")!="branch":
            raise ValueError("exact branch restriction not verified")
    except (ValueError,RuntimeError) as e:
        result["reason"]=str(e)
        return result
    # This is the narrowly scoped credential-isolation task, NOT account-wide billing approval.
    return {**result,"decision":"verified","reason":"current negative/positive controls and exclusive environment branch rule verified","accountWideCutoffVerified":False}

def security(api,head):
    result={"decision":"audit","reason":"independent security and supply-chain approval outstanding","head":head}
    try:
        result["review"]=independent_review(api,95,head,"jbmeadows26")
    except ValueError as e:
        result["reviewBlocker"]=str(e)
    return result

def finish(s,lease,outcome,now):
    validate(s)
    if s["lease"]!=lease or now>=lease["expires"]:
        raise ValueError("stale or expired dispatch")
    task=lease["task"]
    if task not in SCOPE or outcome.get("head")!=lease["head"] or outcome.get("decision") not in ("audit","verified"):
        raise ValueError("invalid assignment disposition")
    if outcome["decision"]=="verified" and task!="EG94-credential-isolation":
        raise ValueError("independent acceptance required")
    out=copy.deepcopy(s)
    t=validate(out)[task]
    t["state"]=outcome["decision"]
    t["evidence"]=outcome
    out["lease"]=None
    out["revision"]+=1
    validate(out)
    return out

def reopen_credential_audit(s, result):
    """Reopen only an audited credential task after fresh verified controls.
    Preserve its original failure; never reset attempt counts or other tasks.
    """
    by=validate(s)
    if set(by)!=SCOPE or s["lease"] is not None:
        raise ValueError("credential recheck scope or active lease")
    task=by["EG94-credential-isolation"]
    if task["state"]!="audit" or task["attempts"]>=MAX_ATTEMPTS:
        return None
    if result.get("decision")!="verified":
        return None
    if not isinstance(task.get("evidence"),dict) or task["evidence"].get("decision")!="audit":
        raise ValueError("missing prior audit evidence")
    out=copy.deepcopy(s)
    row=validate(out)["EG94-credential-isolation"]
    row.setdefault("priorEvidence",[]).append(row["evidence"])
    row["state"]="ready"
    out["revision"]+=1
    validate(out)
    return out

def reconcile_expired_lease(s,now):
    """Dispose an expired administrative lease to audit, never to automatic retry."""
    by=validate(s)
    if set(by)!=SCOPE:
        raise ValueError("assignment scope changed; no recovery")
    if plan(s,now)["action"]!="audit_expired":
        return None
    lease=s["lease"]
    out=expire(s,now)
    task=validate(out)[lease["task"]]
    # Retain any prior evidence and the attempt count. Never expose the lease nonce.
    task.setdefault("expiredLeaseAudits",[]).append({
        "head":lease["head"],"owner":lease["owner"],"expires":lease["expires"],
        "observedAt":now,"automaticRetry":False})
    validate(out)
    return out

def main():
    if os.environ.get("GITHUB_REF")!="refs/heads/engineering/control-plane" or os.environ.get("GITHUB_EVENT_NAME")!="push":
        raise ValueError("wrong workflow scope")
    head=os.environ["GITHUB_SHA"];run=int(os.environ["GITHUB_RUN_ID"]);attempt=int(os.environ["GITHUB_RUN_ATTEMPT"])
    if not SHA.fullmatch(head):
        raise ValueError("invalid head")
    from state_boundary import state_store_from_env
    api=state_store_from_env(writable=True)
    jobs=current_jobs(api,run,head,attempt)
    event=json.load(open(os.environ["GITHUB_EVENT_PATH"]))
    if "[eg94-recheck-credential]" in event["head_commit"]["message"]:
        result=credentials(api,jobs,head)
        s,blob=api.load()
        reopened=reopen_credential_audit(s,result)
        if reopened is not None:
            api.save(s,blob,reopened)
            print("CREDENTIAL AUDIT REOPENED:",json.dumps(result))
        else:
            print("CREDENTIAL RECHECK:",json.dumps(result))
    for _ in range(3):
        s,blob=api.load()
        if set(validate(s))!=SCOPE:
            raise ValueError("assignment scope changed; no dispatch")
        now=int(time.time())
        p=plan(s,now)
        if p["action"]=="audit_expired":
            updated=reconcile_expired_lease(s,now)
            try:
                api.save(s,blob,updated)
            except Conflict:
                # Re-read and replan within the same bounded dispatch loop.
                continue
            check,_=api.load()
            if check!=updated:
                raise ValueError("expired lease audit not persisted")
            print("EXPIRED LEASE AUDITED:",json.dumps({"task":p["task"],"revision":updated["revision"],"automaticRetry":False}))
            continue
        if p["action"]!="claimable":
            print("QUEUE STOP:",json.dumps(p));return
        task=p["task"]
        leased=claim(s,"eg94-ci-"+str(run)+":"+str(attempt),head,int(time.time()))
        api.save(s,blob,leased)
        saved,blob=api.load()
        if saved!=leased:
            raise ValueError("claim not persisted")
        if task=="EG94-credential-isolation":
            result=credentials(api,jobs,head)
        elif task=="EG94-security-audit":
            result=security(api,head)
        else:
            result={"decision":"audit","reason":"cross-workflow activation awaits independent approval","head":head}
        result.update({"run":run,"attempt":attempt})
        updated=finish(saved,leased["lease"],result,int(time.time()))
        api.save(saved,blob,updated)
        check,_=api.load()
        if check!=updated:
            raise ValueError("disposition not persisted")
        print("QUEUE DISPOSITION:",json.dumps({"task":task,"revision":updated["revision"],**result}))
    print("QUEUE STOP: bounded administrative dispatch complete")

if __name__=="__main__":
    main()
