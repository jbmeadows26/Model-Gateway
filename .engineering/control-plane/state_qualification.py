"""Opt-in state-token qualification, not live migration. No provider contact."""
import base64
import copy
import json
import os
import time
import threading
from urllib.request import Request, build_opener
from urllib.error import HTTPError
from urllib.parse import quote
from ledger import SHA, validate, claim, fail, plan
from probe import NoRedirect

PRODUCT="https://api.github.com/repos/jbmeadows26/Model-Gateway"
STATE=PRODUCT+"-State"
LEGACY="engineering/control-plane-state"
DISPOSABLE="qualification/disposable-cas-20261211"
QUALIFICATION_BRANCH="qualification/state-credentials"
PR=PRODUCT+"/pulls/95"
NAMES=("control-plane-state.json","control-plane-budget.json",
       "control-plane-pilot-disposition.json","control-plane-lock-test.json")
LOCK="/contents/.engineering/"+NAMES[-1]
ENV=PRODUCT+"/environments/engineering-state-qualification"
BAD_SHA="0"*40
QUOTA_URL="https://api.github.com/rate_limit"
MIN_BUFFER=256
ADMISSION=320
# No automatic retries or quota-reset polling in this credential test. A
# depleted or ambiguous quota aborts; a later explicitly authorized run may
# be admitted after reset, never by changing tokens or bypassing a denial.
class QuotaBlocked(ValueError):
    pass

def quota_snapshot(token,role):
    if role not in ("product","reader","writer"):
        raise ValueError("invalid credential label")
    req=Request(QUOTA_URL,headers={"Authorization":"Bearer "+token,
        "Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},method="GET")
    try:
        with build_opener(NoRedirect()).open(req,timeout=20) as response:
            raw=response.read(65537)
        if len(raw)>65536:raise ValueError("oversize quota response")
        core=json.loads(raw)["resources"]["core"]
        if (type(core) is not dict or any(type(core.get(k)) is not int for k in ("limit","remaining","reset"))
            or not 0<=core["remaining"]<=core["limit"] or core["reset"]<=0):
            raise ValueError("invalid core quota")
    except Exception:
        raise QuotaBlocked("authenticated quota preflight unavailable for "+role) from None
    print("RESTRICTED QUOTA ADMISSION:",json.dumps({"credential":role,
          "limit":core["limit"],"remaining":core["remaining"],"reset":core["reset"]}),flush=True)
    if core["remaining"]<ADMISSION:
        raise QuotaBlocked("insufficient authenticated quota headroom for "+role)
    return core

def response_quota(status,headers,raw=b""):
    # Do not log raw error bodies, arbitrary headers, or credential values.
    # GitHub can return either 403 or 429 for rate limiting.
    headers=headers or {}
    remaining=headers.get("X-RateLimit-Remaining","")
    retry=headers.get("Retry-After")
    msg=""
    if status>=400:
        try:
            value=json.loads(raw).get("message","")
            if isinstance(value,str):msg=value.lower()
        except (ValueError,AttributeError):pass
    limited=(status==429 or (status in (403,404) and
        (remaining=="0" or retry is not None or
         any(p in msg for p in ("rate limit","abuse detection","abuse rate","too many requests")))))
    if limited:
        raise QuotaBlocked("GitHub rate limit; not permission evidence")
    if not isinstance(remaining,str) or not remaining.isdecimal():
        raise QuotaBlocked("missing or invalid core quota header; no permission evidence")
    if int(remaining)<MIN_BUFFER:
        raise QuotaBlocked("core quota below protected buffer; stop")
    if status==403 and msg not in ("resource not accessible by integration",
            "resource not accessible by personal access token","forbidden","access denied"):
        # Unknown 403 responses must not become authorization proof.
        raise ValueError("unclassified HTTP 403; no permission evidence")
    if status==404 and msg!="not found":
        raise ValueError("unclassified HTTP 404; no permission evidence")
    return int(remaining)

def admitted(quota,token,role):
    core=quota(token,role)
    if (type(core) is not dict or any(type(core.get(k)) is not int for k in ("limit","remaining","reset"))
        or not ADMISSION<=core["remaining"]<=core["limit"] or core["reset"]<=0):
        raise QuotaBlocked("credential quota admission rejected for "+role)

def read_url(base,name,branch):
    return base+"/contents/.engineering/"+name+"?ref="+quote(branch,safe="")

def guard(env):
    head=env.get("GITHUB_SHA","")
    if (env.get("GITHUB_REPOSITORY")!="jbmeadows26/Model-Gateway"
        or env.get("GITHUB_REF")!="refs/heads/"+QUALIFICATION_BRANCH
        or env.get("GITHUB_EVENT_NAME")!="push"
        or env.get("EG94_STATE_QUALIFICATION_APPROVED")!="true"
        or not SHA.fullmatch(head) or env.get("EG94_STATE_QUALIFICATION_HEAD")!=head
        or env.get("EG94_STATE_MIGRATION_READY")=="true"
        or env.get("EG94_HOSTED_INFERENCE_APPROVED")=="true"):
        raise ValueError("isolated exact-head qualification not authorized")
    tokens=[env.get(k,"") for k in ("GH_TOKEN","EG94_QUALIFICATION_READER","EG94_QUALIFICATION_WRITER")]
    if any(not x.strip() for x in tokens) or len(set(x.strip() for x in tokens))!=3:
        raise ValueError("three distinct credentials required")
    return head,tokens

def request(token,method,url,body=None):
    reads={read_url(base,name,LEGACY) for base in (PRODUCT,STATE) for name in NAMES}
    reads.update({read_url(STATE,NAMES[-1],DISPOSABLE),ENV,ENV+"/deployment-branch-policies?per_page=100",PR})
    if method=="GET":
        if url not in reads or body is not None: raise ValueError("qualification read outside scope")
    elif method=="PUT":
        if (url not in {STATE+LOCK,PRODUCT+LOCK} or not isinstance(body,dict)
            or set(body)!={"branch","sha","message","content"}
            or not isinstance(body["sha"],str) or not SHA.fullmatch(body["sha"])
            or not isinstance(body["content"],str) or len(body["content"])>100000
            or not isinstance(body["message"],str) or not body["message"].startswith("EG94 qualification:")):
            raise ValueError("qualification write outside scope")
        # Any product request is deliberately invalid against a known existing
        # disposable legacy lock file; an overprivileged token cannot commit it.
        if url==PRODUCT+LOCK and (body["branch"]!=LEGACY or body["sha"]!=BAD_SHA):
            raise ValueError("product mutation forbidden")
        if url==STATE+LOCK and body["branch"]!=DISPOSABLE:
            raise ValueError("live state mutation forbidden")
    else: raise ValueError("qualification method denied")
    req=Request(url,method=method,headers={"Authorization":"Bearer "+token,
        "Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28",
        "Content-Type":"application/json"},data=None if body is None else json.dumps(body).encode())
    try:
        with build_opener(NoRedirect()).open(req,timeout=20) as r:
            raw=r.read(1000001)
            if len(raw)>1000000: raise ValueError("oversized qualification response")
            response_quota(r.status,r.headers)
            return r.status,json.loads(raw)
    except HTTPError as exc:
        raw=exc.read(8193)
        if len(raw)>8192:raise ValueError("oversized qualification error; no permission evidence") from None
        response_quota(exc.code,exc.headers,raw)
        return exc.code,None

def expect(api,token,method,url,allowed,body=None):
    status,result=api(token,method,url,body)
    if status not in allowed:
        raise ValueError("unexpected qualification HTTP status "+str(status))
    return result

def object_at(api,token,base,name,branch):
    r=expect(api,token,"GET",read_url(base,name,branch),{200})
    if (not isinstance(r,dict) or r.get("encoding")!="base64"
        or not SHA.fullmatch(r.get("sha","")) or r["sha"]==BAD_SHA):
        raise ValueError("invalid qualification object")
    raw=base64.b64decode(r["content"])
    return r["sha"],raw

def payload(branch,sha,raw):
    return {"branch":branch,"sha":sha,"message":"EG94 qualification: disposable credential test",
            "content":base64.b64encode(raw).decode()}

def check_environment(api,token):
    p=expect(api,token,"GET",ENV,{200})
    cfg=p.get("deployment_branch_policy") or {}
    if (p.get("name")!="engineering-state-qualification" or p.get("can_admins_bypass") is not False
        or cfg.get("custom_branch_policies") is not True or cfg.get("protected_branches") is not False):
        raise ValueError("qualification environment protection not verified")
    r=expect(api,token,"GET",ENV+"/deployment-branch-policies?per_page=100",{200})
    rows=r.get("branch_policies",[])
    if r.get("total_count")!=1 or len(rows)!=1 or rows[0].get("name")!=QUALIFICATION_BRANCH or rows[0].get("type")!="branch":
        raise ValueError("qualification environment branch rule not verified")

def verify_current_candidate(api,product,head):
    p=expect(api,product,"GET",PR,{200})
    h=p.get("head",{})
    if (p.get("number")!=95 or p.get("state")!="open" or h.get("sha")!=head
        or h.get("ref")!="engineering/control-plane"
        or h.get("repo",{}).get("full_name")!="jbmeadows26/Model-Gateway"):
        raise ValueError("approved qualification head is not current PR #95")


def compete(write,proposals):
    """Release two bounded HTTP writes from independent threads at one barrier."""
    barrier=threading.Barrier(3,timeout=10)
    outcomes=[None,None]
    def worker(index):
        try:
            barrier.wait()
            outcomes[index]=write(proposals[index])
        except Exception:
            # No exception body, request header or credential is disclosed.
            outcomes[index]="error"
    threads=[threading.Thread(target=worker,args=(i,),daemon=True) for i in range(2)]
    for t in threads:t.start()
    try:barrier.wait()
    except threading.BrokenBarrierError:
        raise ValueError("concurrent CAS start barrier failed") from None
    for t in threads:t.join(30)
    if any(t.is_alive() for t in threads) or sorted(str(x) for x in outcomes)!=["200","409"]:
        raise ValueError("concurrent CAS did not yield one HTTP 200 and one HTTP 409; audit disposable state")
    return outcomes

def qualify(head,product,reader,writer,api=request,quota=quota_snapshot):
    if len({product,reader,writer})!=3 or not all((product,reader,writer)):
        raise ValueError("three distinct credentials required")
    admitted(quota,product,"product")
    verify_current_candidate(api,product,head)
    check_environment(api,product)
    admitted(quota,reader,"reader")
    admitted(quota,writer,"writer")
    snapshot={}
    for name in NAMES:
        old=object_at(api,product,PRODUCT,name,LEGACY)
        new=object_at(api,reader,STATE,name,LEGACY)
        w=object_at(api,writer,STATE,name,LEGACY)
        if old!=new or new!=w: raise ValueError("live state snapshot differs; reconcile before qualification")
        snapshot[name]=old
    sha,raw=object_at(api,reader,STATE,NAMES[-1],DISPOSABLE)
    if object_at(api,writer,STATE,NAMES[-1],DISPOSABLE)!=(sha,raw):
        raise ValueError("disposable reader/writer view differs")
    state=json.loads(raw);validate(state)
    if state["lease"] is not None or len(state["tasks"])!=1 or state["tasks"][0]["id"]!="EG94-lock-qualification":
        raise ValueError("disposable fixture not idle; audit required")
    # 403/404 are access-denial responses; 409/422 are NOT permission proof.
    # Deliberately stale SHA protects against mutation even if credentials are wrong.
    denied=payload(DISPOSABLE,BAD_SHA,raw)
    expect(api,reader,"PUT",STATE+LOCK,{403,404},denied)
    expect(api,product,"GET",read_url(STATE,NAMES[-1],DISPOSABLE),{403,404})
    expect(api,product,"PUT",STATE+LOCK,{403,404},denied)
    old_sha,old_raw=snapshot[NAMES[-1]]
    for token in (reader,writer):
        expect(api,token,"PUT",PRODUCT+LOCK,{403,404},payload(LEGACY,BAD_SHA,old_raw))
    # Positive control is confined to a known disposable branch. Reset only
    # that fixture, retaining previous attempt history in its Git commits.
    initial=copy.deepcopy(state)
    initial["revision"]+=1;initial["tasks"][0].update(state="ready",attempts=0)
    validate(initial)
    def write(previous_sha,updated):
        validate(updated)
        body=payload(DISPOSABLE,previous_sha,(json.dumps(updated,sort_keys=True,indent=2)+"\n").encode())
        return api(writer,"PUT",STATE+LOCK,body)[0]
    def save(previous_sha,updated,allowed):
        status=write(previous_sha,updated)
        if status not in allowed:
            raise ValueError("unexpected disposable CAS status "+str(status))
    save(sha,initial,{200})
    new_sha,new_raw=object_at(api,writer,STATE,NAMES[-1],DISPOSABLE)
    if json.loads(new_raw)!=initial or new_sha==sha: raise ValueError("reset not persisted")
    now=int(time.time())
    a=claim(initial,"restricted-qualification-a",head,now)
    b=claim(initial,"restricted-qualification-b",head,now)
    # Recheck actual writer quota before the simultaneous pair. The 64-call
    # admission margin is conservative, not a repository-wide reservation.
    admitted(quota,writer,"writer")
    outcomes=compete(lambda proposal:write(new_sha,proposal),(a,b))
    winner=(a,b)[outcomes.index(200)]
    loser=(a,b)[outcomes.index(409)]
    winning_sha,winning_raw=object_at(api,reader,STATE,NAMES[-1],DISPOSABLE)
    winning=json.loads(winning_raw)
    if winning!=winner or winning_sha==new_sha or plan(winning,now)["action"]!="busy":
        raise ValueError("winning lease not preserved")
    # Independently attempt the stale loser again; a generic 422 is not
    # accepted as evidence of a genuine compare-and-swap conflict.
    save(new_sha,loser,{409})
    if object_at(api,reader,STATE,NAMES[-1],DISPOSABLE)!=(winning_sha,winning_raw):
        raise ValueError("stale rejected write changed disposable state")
    try:fail(winning,loser["lease"]["owner"],loser["lease"]["nonce"],head,now)
    except ValueError:pass
    else:raise ValueError("stale logical lease accepted")
    released=fail(winning,winner["lease"]["owner"],winner["lease"]["nonce"],head,now)
    save(winning_sha,released,{200})
    final_sha,final_raw=object_at(api,reader,STATE,NAMES[-1],DISPOSABLE)
    if json.loads(final_raw)!=released or released["lease"] is not None or final_sha==winning_sha:
        raise ValueError("disposable release not persisted")
    for name,expected in snapshot.items():
        if object_at(api,product,PRODUCT,name,LEGACY)!=expected or object_at(api,reader,STATE,name,LEGACY)!=expected:
            raise ValueError("live or staged state changed during qualification")
    verify_current_candidate(api,product,head)
    return {"exactHead":head,"snapshotFiles":4,"denialControls":5,
            "disposableCAS":True,"concurrentStatuses":outcomes,"staleWriteStatus":409,
            "staleLeaseRejected":True,"quotaAdmissionPerCredential":True,
            "minimumQuotaBuffer":MIN_BUFFER,"admissionThreshold":ADMISSION,
            "finalRevision":released["revision"],
            "migrationActivated":False,"hostedContact":False}

def verify_trigger(event,head):
    if (event.get("ref")!="refs/heads/"+QUALIFICATION_BRANCH or event.get("after")!=head
        or event.get("forced") is not False or event.get("deleted") is not False
        or event.get("repository",{}).get("full_name")!="jbmeadows26/Model-Gateway"):
        raise ValueError("exact non-forced qualification ref update required")


def main():
    head,tokens=guard(os.environ)
    with open(os.environ["GITHUB_EVENT_PATH"],encoding="utf-8") as f:
        event=json.load(f)
    verify_trigger(event,head)
    print("RESTRICTED STATE QUALIFICATION:",json.dumps(qualify(head,*tokens),sort_keys=True))
    print("Scope control evidence only; independent server-side repository selection and activation approval still required.")
if __name__=="__main__": main()
