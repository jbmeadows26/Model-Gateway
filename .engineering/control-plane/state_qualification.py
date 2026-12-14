"""Opt-in state-token qualification, not live migration. No provider contact."""
import base64
import copy
import hashlib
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
        or env.get("EG94_STATE_MIGRATION_READY")!="false"
        or env.get("EG94_HOSTED_INFERENCE_APPROVED")!="false"):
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
        "Content-Type":"application/json","Cache-Control":"no-cache"},data=None if body is None else json.dumps(body).encode())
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
    if blob_sha(raw)!=r["sha"]:
        raise ValueError("qualification blob digest mismatch")
    return r["sha"],raw

def blob_sha(raw):
    return hashlib.sha1(b"blob "+str(len(raw)).encode()+bytes([0])+raw).hexdigest()

def state_bytes(state):
    validate(state)
    return (json.dumps(state,sort_keys=True,indent=2)+"\n").encode()

def read_back(api,token,previous,expected,*,sleep=time.sleep):
    """Only the exact authenticated predecessor may be transiently stale.
    Do not retry unexpected bytes, unauthorized reads, or quota failures."""
    if (previous==expected or previous[0]==expected[0]
        or any(blob_sha(raw)!=sha for sha,raw in (previous,expected))):
        raise ValueError("invalid expected read-back transition")
    for attempt in range(4):
        observed=object_at(api,token,STATE,NAMES[-1],DISPOSABLE)
        if observed==expected:
            print("RESTRICTED READBACK:",json.dumps({"attempts":attempt+1,
                  "expectedBlob":expected[0],"revision":json.loads(expected[1])["revision"]}),flush=True)
            return observed
        if observed!=previous:
            raise ValueError("unexpected disposable blob during read-back; audit")
        if attempt<3:sleep(attempt+1)
    raise ValueError("expected disposable blob not visible within four reads; audit")

def write_once(api,writer,previous_sha,updated):
    raw=state_bytes(updated)
    expected=(blob_sha(raw),raw)
    status,result=api(writer,"PUT",STATE+LOCK,payload(DISPOSABLE,previous_sha,raw))
    if status==200:
        if (not isinstance(result,dict) or not isinstance(result.get("content"),dict)
            or result["content"].get("sha")!=expected[0]):
            raise ValueError("write response did not attest expected blob; audit")
    return status,expected

def reconcile_pair(api,reader,writer,previous,expected):
    # Separate restricted identities independently authenticate the exact bytes.
    read_back(api,writer,previous,expected)
    return read_back(api,reader,previous,expected)

def qualify_cache(api,reader,writer,quota,head,current):
    """Exercise the real cache adapter with explicitly synthetic test data on
    the existing disposable lock file only. No production cache or publication."""
    from github_supervisor import HistoricalReceiptCache
    field=HistoricalReceiptCache.FIELD
    initial=json.loads(current[1]);validate(initial)
    if initial["lease"] is not None or field in initial:
        raise ValueError("disposable cache fixture not clean; audit")
    class Store:
        def __init__(self):self.current=current;self.writes=0
        def load(self):
            actual=object_at(api,reader,STATE,NAMES[-1],DISPOSABLE)
            if actual!=self.current:raise ValueError("disposable cache state changed; audit")
            return json.loads(actual[1]),actual[0]
        def save(self,previous,sha,updated):
            before=json.loads(self.current[1])
            if (previous!=before or sha!=self.current[0] or updated["revision"]!=before["revision"]+1
                or {k:v for k,v in updated.items() if k not in (field,"revision")}
                  !={k:v for k,v in before.items() if k not in (field,"revision")}):
                raise ValueError("cache write outside disposable transition")
            admitted(quota,reader,"reader");admitted(quota,writer,"writer")
            status,expected=write_once(api,writer,sha,updated)
            # Do not trigger the cache adapter's Conflict retry in this test.
            if status!=200:raise ValueError("disposable cache CAS rejected; audit")
            self.current=reconcile_pair(api,reader,writer,self.current,expected)
            self.writes+=1
    store=Store()
    # Synthetic, reserved test identity is never submitted to intake/publication.
    repo="jbmeadows26/Model-Gateway"
    run={"id":900000000000001,"run_attempt":1,"head_sha":head,"workflow_id":900000000000002,
         "head_branch":QUALIFICATION_BRANCH,"status":"completed","conclusion":"failure","event":"push",
         "name":"disposable cache qualification fixture only","repository":{"full_name":repo},"head_repository":{"full_name":repo}}
    receipt={"issue":96,"id":run["id"],"attempt":1,"head":head,"conclusion":"failure",
             "job_count":1,"classification":"terminal-jobs-verified","failed_jobs":[900000000000003]}
    cache=HistoricalReceiptCache(store)
    if cache.lookup(run) is not None:raise ValueError("unexpected existing cache fixture")
    cache.remember(run,receipt)
    if not cache.flush():raise ValueError("cache fixture did not persist")
    # New adapter instance and fresh server reads: not in-process cache reuse.
    again=HistoricalReceiptCache(store)
    if again.lookup(run)!=receipt or again.lookup(dict(run,run_attempt=2)) is not None or again.lookup(dict(run,workflow_id=900000000000004)) is not None:
        raise ValueError("persisted cache identity verification failed")
    again.remember(run,receipt)
    if again.flush() or store.writes!=1:raise ValueError("duplicate cache write")
    try:again.remember(run,dict(receipt,issue=95))
    except ValueError:pass
    else:raise ValueError("conflicting cache receipt accepted")
    # Restore only the test field; retain normal revision history and every
    # unrelated state field. No retry if cleanup fails.
    before,sha=store.load();clean=copy.deepcopy(before)
    del clean[field];clean["revision"]+=1
    store.save(before,sha,clean)
    final,_=store.load()
    expected=copy.deepcopy(initial);expected["revision"]+=2
    if final!=expected or store.writes!=2:raise ValueError("cache fixture cleanup not verified")
    print("RESTRICTED CACHE ADAPTER: PASS (disposable synthetic receipt; no activation)",flush=True)
    return store.current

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
        return write_once(api,writer,previous_sha,updated)[0]
    def save(previous_sha,updated,allowed):
        status,expected=write_once(api,writer,previous_sha,updated)
        if status not in allowed:
            raise ValueError("unexpected disposable CAS status "+str(status))
        return expected
    admitted(quota,reader,"reader");admitted(quota,writer,"writer")
    expected=save(sha,initial,{200})
    new_sha,new_raw=reconcile_pair(api,reader,writer,(sha,raw),expected)
    now=int(time.time())
    a=claim(initial,"restricted-qualification-a",head,now)
    b=claim(initial,"restricted-qualification-b",head,now)
    # Recheck actual writer quota before the simultaneous pair. The 64-call
    # admission margin is conservative, not a repository-wide reservation.
    admitted(quota,reader,"reader");admitted(quota,writer,"writer")
    outcomes=compete(lambda proposal:write(new_sha,proposal),(a,b))
    winner=(a,b)[outcomes.index(200)]
    loser=(a,b)[outcomes.index(409)]
    winning_bytes=state_bytes(winner)
    winning_sha,winning_raw=reconcile_pair(api,reader,writer,(new_sha,new_raw),(blob_sha(winning_bytes),winning_bytes))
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
    admitted(quota,reader,"reader");admitted(quota,writer,"writer")
    expected=save(winning_sha,released,{200})
    final_sha,final_raw=reconcile_pair(api,reader,writer,(winning_sha,winning_raw),expected)
    if json.loads(final_raw)!=released or released["lease"] is not None or final_sha==winning_sha:
        raise ValueError("disposable release not persisted")
    final_sha,final_raw=qualify_cache(api,reader,writer,quota,head,(final_sha,final_raw))
    for name,expected in snapshot.items():
        if object_at(api,product,PRODUCT,name,LEGACY)!=expected or object_at(api,reader,STATE,name,LEGACY)!=expected:
            raise ValueError("live or staged state changed during qualification")
    verify_current_candidate(api,product,head)
    return {"exactHead":head,"snapshotFiles":4,"denialControls":5,
            "disposableCAS":True,"concurrentStatuses":outcomes,"staleWriteStatus":409,
            "staleLeaseRejected":True,"quotaAdmissionPerCredential":True,
            "minimumQuotaBuffer":MIN_BUFFER,"admissionThreshold":ADMISSION,
            "readbackReconciled":True,"disposableCacheAdapter":True,
            "cacheFixtureCleaned":True,"cacheActivationQualified":False,
            "finalRevision":json.loads(final_raw)["revision"],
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
