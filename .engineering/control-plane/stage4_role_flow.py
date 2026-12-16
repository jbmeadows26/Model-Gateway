"""Bounded Stage4 role qualification. No state writes, approvals or hosted inference.
Only the approved fixed role contracts may be dispatched. Each trusted runner
executes the pinned role checkout, not commands from an artifact or model.
The separate consumer independently reads GitHub metadata and immutable ZIP.
"""
import hashlib
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import time
from urllib.request import Request, build_opener
from urllib.error import HTTPError
from probe import NoRedirect
import stage4_assignment as s

WORKFLOW=".github/workflows/eg94-parallel-qualification.yml"
BRANCH="engineering/control-plane"
TASK="PR95-7689590969-stage4-live"
BASE="https://api.github.com/repos/"+s.REPO+"/actions/"
SOURCES={
    "release":("79d1ef2963fbdf94f53625428e6817840dda19de","current exact release PR/run reconciliation and exception disposition; no deployment"),
    "device":("22a3d4846930e91f44676d60874c91687721de68","24 policy checks, actual three-engine cross-tab lease/cancel/install/worker controls; no physical-device claim"),
    "multimodal":("ab66b685268f0fc119c12b7f232d2a1832e032c6","four real speech cases per engine, WER <= 0.20 CER <= 0.15, invalid audio rejection and zero private-phase outbound"),
    "multi-model":(None,"fresh native Qwen coder receipt for nonblank text bound 160; typed verifier proof; three distinct engineering models and independent guard/corroboration still required"),
    "qa":(None,"fresh deterministic security and logical-replay controls; separate authorized independent acceptance still required"),
}
STEPS=["Run assigned role checks","Issue execution-bound role evidence","Upload immutable role receipt"]

def scope():
    head=os.environ["GITHUB_SHA"]
    run=int(os.environ["GITHUB_RUN_ID"])
    s.require(os.environ.get("GITHUB_REPOSITORY")==s.REPO and os.environ.get("GITHUB_REF")=="refs/heads/"+BRANCH
              and os.environ.get("GITHUB_EVENT_NAME") in ("push","workflow_dispatch")
              and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and s.sha40(head) and s.positive(run))
    s.require(subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip()==head)
    s.require(os.environ.get("EG94_STATE_MIGRATION_READY")!="true"
              and not os.environ.get("EG94_STATE_TOKEN"))
    return head,run

def contract_for(role,head):
    checkout,criteria=SOURCES[role]
    return {"schema":1,"role":role,"task":TASK,"baseline":s.BASELINE,
            "qualificationHead":head,"checkoutHead":checkout or head,
            "criteria":criteria,"authorization":"BLOCKED"}

def planned(role,head,challenge):
    contract=contract_for(role,head)
    a={"role":role,"task":TASK,"sourceHead":head,"sourceBranch":BRANCH,
       "checkoutHead":contract["checkoutHead"],"workflow":WORKFLOW,
       "jobName":"stage4-"+role,"steps":STEPS,"contractSha256":s.digest(s.canonical(contract))}
    s.require(s.hex64(challenge));s.assignment(a)
    return {"assignment":a,"challenge":challenge,"contract":contract}

def dispatch():
    head,_=scope()
    plan={role:planned(role,head,secrets.token_hex(32)) for role in sorted(SOURCES)}
    with open(os.environ["GITHUB_OUTPUT"],"a") as f:
        f.write("plan="+s.canonical(plan).decode()+"\n")
    print("STAGE4 DISPATCH:",json.dumps({role:s.assignment(row["assignment"]) for role,row in plan.items()}))

def plan_for(role,head):
    plan=json.loads(os.environ["STAGE4_PLAN"])
    s.require(type(plan) is dict and set(plan)==set(SOURCES))
    p=plan[role]
    s.require(p==planned(role,head,p["challenge"]))
    return p

def api(path):
    token=os.environ["GH_TOKEN"]
    s.require(bool(token) and (path.startswith("runs/") or path.startswith("artifacts/")))
    req=Request(BASE+path,headers={"Authorization":"Bearer "+token,"Accept":"application/vnd.github+json",
                                  "X-GitHub-Api-Version":"2022-11-28"})
    # Only a server-signaled, short rate-limit delay is retryable. An
    # unexplained 403 remains a hard failure, not a permission bypass.
    for attempt in range(2):
        try:
            with build_opener(NoRedirect()).open(req,timeout=45) as response:
                raw=response.read(8_000_001)
            s.require(len(raw)<=8_000_000)
            return json.loads(raw)
        except HTTPError as exc:
            delay=rate_limit_delay(exc.code,exc.headers,int(time.time()))
            primary=primary_rate_exhausted(exc.code,exc.headers)
            kind="jobs" if "/jobs?" in path else ("artifacts" if "artifacts" in path else "run")
            reset=exc.headers.get("X-RateLimit-Reset","") if exc.headers else ""
            print("STAGE4 API DENIAL:",json.dumps({"endpoint":kind,"status":exc.code,
                "primaryRateExhausted":primary,"reset":int(reset) if primary and reset.isdecimal() else None,
                "rateLimitSignaled":primary or delay is not None,"boundedRetry":attempt==0 and delay is not None}),flush=True)
            if attempt or delay is None:
                raise
            time.sleep(delay)
    raise AssertionError("unreachable")

def primary_rate_exhausted(code,headers):
    return code in (403,429) and headers is not None and headers.get("X-RateLimit-Remaining")=="0"

def rate_limit_delay(code,headers,now):
    if code not in (403,429) or headers is None:
        return None
    retry=headers.get("Retry-After","")
    if retry.isdecimal():
        delay=int(retry)
    elif headers.get("X-RateLimit-Remaining")=="0" and headers.get("X-RateLimit-Reset","").isdecimal():
        delay=int(headers["X-RateLimit-Reset"])-now+1
    else:
        return None
    return max(1,delay) if 0<=delay<=20 else None

def quota_gate(wait=False,*,clock=time.time,sleep=time.sleep,read=None,minimum=256):
    s.require(type(minimum) is int and 256<=minimum<=1000)
    # Authenticated rate-limit endpoint does not spend the primary REST quota.
    # No other credentials, anonymous fallback, polling loop or quota bypass.
    if read is None:
        def read():
            req=Request("https://api.github.com/rate_limit",headers={
                "Authorization":"Bearer "+os.environ["GH_TOKEN"],"Accept":"application/vnd.github+json",
                "X-GitHub-Api-Version":"2022-11-28"},method="GET")
            with build_opener(NoRedirect()).open(req,timeout=20) as response:
                raw=response.read(65537)
            s.require(len(raw)<=65536)
            return json.loads(raw)["resources"]["core"]
    def checked():
        core=read()
        s.require(type(core) is dict and all(type(core.get(k)) is int for k in ("limit","remaining","reset"))
                  and 0<=core["remaining"]<=core["limit"] and core["reset"]>0)
        print("STAGE4 CORE QUOTA:",json.dumps({k:core[k] for k in ("limit","remaining","reset")}),flush=True)
        return core
    core=checked()
    # Reserve a conservative headroom for the bounded producer and consumer
    # reads. This is an admission check, not an exclusive quota reservation.
    if core["remaining"]>=minimum:
        return
    delay=core["reset"]-int(clock())+2
    if wait and 0<delay<=2100:
        print("STAGE4 QUOTA DEFER:",json.dumps({"seconds":delay,"singleWait":True}),flush=True)
        sleep(delay)
        core=checked()
        if core["remaining"]>=minimum:
            return
    raise RuntimeError("STAGE4 primary API budget insufficient; defer without executing role checks")

def metadata(run):
    return api("runs/"+str(run)),api("runs/"+str(run)+"/jobs?filter=latest&per_page=100")

def job_identity(a,run,meta,jobs,completed):
    s.require(meta["id"]==run and meta["head_sha"]==a["sourceHead"]
              and meta["head_branch"]==BRANCH and meta["path"].split("@")[0]==WORKFLOW
              and meta["repository"]["id"]==meta["head_repository"]["id"]==s.REPO_ID
              and type(meta["run_attempt"]) is int and meta["run_attempt"]==1)
    rows=jobs["jobs"]
    s.require(len(rows)==jobs["total_count"]<=100)
    matches=[j for j in rows if j["name"]==a["jobName"]]
    s.require(len(matches)==1)
    j=matches[0];i={"run":run,"job":j["id"],"head":a["sourceHead"],"attempt":1}
    s.require(s.identity(i) and j["run_id"]==run and j["head_sha"]==a["sourceHead"]
              and type(j["run_attempt"]) is int and j["run_attempt"]==1)
    if completed:
        s.source_identity(a,i,meta,jobs)
    else:
        s.require(j["status"]=="in_progress" and meta["status"]=="in_progress")
        # GitHub step metadata is eventually consistent. Do not issue
        # a receipt until the preceding role check is authoritatively green.
    return i

def producer_identity(a,run):
    original=None
    for _ in range(10):
        meta,jobs=metadata(run);i=job_identity(a,run,meta,jobs,False)
        s.require(original is None or i==original)
        original=i
        j=next(x for x in jobs["jobs"] if x["id"]==i["job"])
        checks=[x["conclusion"] for x in j["steps"] if x["name"]==STEPS[0]]
        if checks==["success"]:
            return i
        s.require(checks in ([],[None]))
        time.sleep(2)
    raise ValueError("preceding role check not yet verified by GitHub")

def bounded(path,limit=4_000_000):
    with Path(path).open("rb") as f: raw=f.read(limit+1)
    s.require(0<len(raw)<=limit)
    return raw

def produce(role):
    head,run=scope()
    s.require(os.environ.get("GITHUB_JOB")=="stage4-"+role)
    p=plan_for(role,head);a=p["assignment"]
    source=Path("role-source") if SOURCES[role][0] else Path(".")
    s.require(subprocess.check_output(["git","-C",str(source),"rev-parse","HEAD"],text=True).strip()==a["checkoutHead"])
    candidate=bounded("role-output/candidate.bin")
    result=bounded("role-output/result.json")
    parsed=json.loads(result)
    s.require(type(parsed) is dict and parsed["role"]==role and parsed["checkoutHead"]==a["checkoutHead"]
              and parsed["authorization"]=="BLOCKED" and parsed["parityCredit"]==0)
    if role=="multi-model":
        s.require(parsed["nativeInference"] is True and parsed["historicalReplay"] is False
                  and parsed["rawCandidateSha256"]==s.digest(candidate))
    i=producer_identity(a,run)
    contract=s.canonical(p["contract"])
    e={"schema":1,"assignmentKey":s.assignment(a),"assignmentSha256":s.digest(s.canonical(a)),
       "identity":i,"challenge":p["challenge"],"candidateSha256":s.digest(candidate),
       "contractSha256":s.digest(contract),"resultSha256":s.digest(result)}
    root=Path("role-receipt");root.mkdir()
    for name,raw in (("envelope.json",s.canonical(e)),("candidate.bin",candidate),
                     ("contract.json",contract),("result.json",result)):
        (root/name).write_bytes(raw)
    with open(os.environ["GITHUB_OUTPUT"],"a") as f:f.write("artifact_name=stage4-"+s.assignment(a)+"\n")
    print("STAGE4 PRODUCER:",json.dumps({"role":role,"identity":i,"assignmentKey":e["assignmentKey"],
                                          "candidateSha256":e["candidateSha256"],"authorization":"BLOCKED"}))

def consume(role):
    head,run=scope()
    p=plan_for(role,head);a=p["assignment"]
    needs=json.loads(os.environ["STAGE4_NEEDS"])
    n=needs["stage4-"+role]
    if n["result"]!="success":
        print("STAGE4 ROLE BLOCKED:",json.dumps({"role":role,"producerConclusion":n["result"],"parityCredit":0}))
        raise ValueError("producer did not complete")
    aid=n["outputs"]["artifact_id"];sha=n["outputs"]["artifact_digest"].removeprefix("sha256:")
    s.require(aid.isdecimal() and s.positive(int(aid)) and s.hex64(sha));aid=int(aid)
    meta,jobs=metadata(run);i=job_identity(a,run,meta,jobs,True)
    artifact=api("artifacts/"+str(aid));listing=api("runs/"+str(run)+"/artifacts?per_page=100")
    # Trusted read-only runner only. Curl strips Authorization on cross-origin redirect.
    dest=Path("role-producer.zip")
    subprocess.run(["curl","--fail","--silent","--show-error","--location","--proto","=https",
                    "--proto-redir","=https","--max-time","90","--max-filesize","16000000",
                    "-H","Authorization: Bearer "+os.environ["GH_TOKEN"],"-H","Accept: application/vnd.github+json",
                    BASE+"artifacts/"+str(aid)+"/zip","-o",str(dest)],check=True)
    receipt=s.enroll(a,i,p["challenge"],s.canonical(p["contract"]),meta,jobs,artifact,listing,aid,sha,bounded(dest,16_000_000))
    # No state credentials in this runner. Receipt is not a role approval.
    out={"role":role,"qualificationHead":head,"assignment":a,"receipt":receipt,
         "authenticated":True,"independentAcceptance":False,"persistentStateWrites":0,
         "productionApproved":False,"parityCredit":0}
    Path("role-consumer.json").write_bytes(s.canonical(out))
    print("STAGE4 AUTHENTICATED:",json.dumps(out,sort_keys=True))

if __name__=="__main__":
    mode=sys.argv[1]
    if mode=="dispatch" and len(sys.argv)==2:dispatch()
    elif mode=="quota" and sys.argv[2:] in ([],["wait"]):
        scope()
        quota_gate(wait=sys.argv[2:]==["wait"],minimum=320)
    elif mode in ("produce","consume") and len(sys.argv)==3 and sys.argv[2] in SOURCES:
        {"produce":produce,"consume":consume}[mode](sys.argv[2])
    else:raise SystemExit("invalid qualification mode")
