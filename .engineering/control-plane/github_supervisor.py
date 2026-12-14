"""GitHub-only deterministic supervisor. No inference, source writes or releases."""
import concurrent.futures as cf
import copy
import json
import os
import re
import threading
from urllib.error import HTTPError
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.parse import urlencode
from datetime import datetime, timedelta, timezone

REPO="jbmeadows26/Model-Gateway"
BASE="https://api.github.com/repos/"+REPO
WEB="https://github.com/"+REPO
TRACKS=(
 (80,81,"engineering/extended-vision-audio-accuracy","Vision/audio"),
 (82,93,"engineering/independent-document-review","Document review"),
 (83,87,"engineering/device-adaptive-resources","Device resources"),
 (84,90,"engineering/advanced-pdf-processing","PDF"),
 (85,89,"engineering/unified-multimodal-workspace","Workspace"),
 (86,91,"engineering/native-voice-video-frames","Voice/video"),
 (88,92,"engineering/shared-qualification-artifact-integrity","Qualification"),
 (94,95,"engineering/control-plane","Automation"),
 (77,69,"qa/functional-acceptance","Functional acceptance"),
 (76,76,"qa/workspace-device-lifecycle","QA"),
 (77,71,"release/production-preflight","Release"),
 (77,62,"feat/testing-visual-gate-local-access","Launch candidate"),
)
EVENT_WORKFLOWS=frozenset(["Delivery reset Kokoro frozen WAV diagnosis","Customer BYOK review transport policy","Device-adaptive admission policy","Advanced PDF isolated candidate","Unified multimodal workspace admission and native evaluation","Selected native video frame regression","Shared qualification artifact integrity pilot","EG94 parallel engineering qualification","EG94 agentic framework and local execution pilot","Integrated workspace cross-device QA","Workspace functional acceptance","Exact browser-local model inference QA","Cross-device inference QA","Marketing browser QA","Production release preflight regression","EG94 isolated control plane","Consolidated security boundary qualification","Consolidated local license and runtime evidence","Native direct provider contract QA","Independent multimodal model coverage audit","Consolidated product dependency security qualification","Product transitive license inventory","Commercial release source and bundle qualification","Publish independent Free Model Gateway","Marketing preview build","Extended cross-device platform QA","Shared engineering security gate"])
SHA=re.compile(r"[0-9a-f]{40}")
FAILURES={"failure","cancelled","timed_out","action_required","startup_failure","stale"}
INBOX="/issues/96/comments"
# Historical receipts are intentionally slower than current-head triage.
MAX_HISTORICAL_PUBLICATIONS=5
# Freeze the lower bound at the first audited outstanding inventory. Never
# advance it automatically: a rolling window silently loses deferred receipts.
HISTORICAL_RECONCILIATION_SINCE="2026-12-09T07:32:43Z"

def historical_reconciliation_start():
    return HISTORICAL_RECONCILIATION_SINCE
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): raise ValueError("redirect denied")
class QuotaDeferred(RuntimeError):
    """No work or acceptance inferred from an exhausted local/shared budget."""

class RequestBudget:
    """Conservative per-invocation budget, not an exclusive hourly reservation."""
    CAPS={"routine":96,"historical":32}
    FLOOR={"routine":65,"historical":90}
    def __init__(self,core):
        if (type(core) is not dict or any(type(core.get(k)) is not int for k in ("limit","remaining","reset"))
            or not 0<=core["remaining"]<=core["limit"] or core["limit"]<=0 or core["reset"]<=0):
            raise ValueError("invalid authenticated core quota")
        self.limit=core["limit"];self.remaining=core["remaining"];self.reset=core["reset"]
        self.used={"routine":0,"historical":0}
        self.shared_caps={}
        self.lock=threading.Lock()
    def restrict(self,category,grant):
        with self.lock:
            if category not in self.CAPS or type(grant) is not int or not 0<grant<=self.CAPS[category] or self.used[category]!=0 or category in self.shared_caps:
                raise ValueError("invalid shared REST reservation")
            self.shared_caps[category]=grant
    def claim(self,category):
        with self.lock:
            floor=max(256,(self.limit*self.FLOOR[category]+99)//100)
            cap=min(self.CAPS[category],self.limit*(25 if category=="routine" else 10)//100,self.shared_caps.get(category,self.CAPS[category]))
            if self.remaining<=floor or self.used[category]>=cap:
                raise QuotaDeferred("shared API headroom or invocation cap reached")
            self.remaining-=1;self.used[category]+=1
    def observe(self,headers):
        # Concurrent responses can arrive out of order; never increase the
        # locally available budget mid-invocation.
        value=headers.get("X-RateLimit-Remaining","")
        if isinstance(value,str) and value.isdecimal():
            with self.lock:self.remaining=min(self.remaining,int(value))
    def snapshot(self):
        with self.lock:return {"limit":self.limit,"remainingConservative":self.remaining,
                               "reset":self.reset,"requests":dict(self.used)}

class API:
    def __init__(self,token,*,budgeted=False):
        if not token: raise ValueError("missing scoped GitHub token")
        self.token=token
        self._quota_exhausted=threading.Event()
        self.budget=None
        self.category="routine"
        self.telemetry_lock=threading.Lock()
        self.transport_counts={}
        self.response_counts={}
        self.first_headers=None
        self.last_headers=None
        self.admission=None
        if budgeted:
            req=Request("https://api.github.com/rate_limit",headers={"Authorization":"Bearer "+self.token,
                "Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},method="GET")
            self.record_request("quota")
            with build_opener(NoRedirect()).open(req,timeout=20) as response:
                self.record_response(response.status,response.headers)
                raw=response.read(65537)
            if len(raw)>65536:raise ValueError("oversize rate limit response")
            core=json.loads(raw)["resources"]["core"]
            self.budget=RequestBudget(core)
            self.admission=dict(self.budget.snapshot(),used=core.get("used"))
            if self.budget.remaining<320:
                self._quota_exhausted.set()
                raise QuotaDeferred("authenticated core quota admission below 320")
    @staticmethod
    def safe_headers(headers):
        # Fixed names, numeric values only. No raw error bodies or credentials.
        result={}
        for name in ("X-RateLimit-Limit","X-RateLimit-Remaining","X-RateLimit-Used","X-RateLimit-Reset","Retry-After"):
            v=(headers or {}).get(name)
            result[name]=int(v) if isinstance(v,str) and v.isdecimal() and len(v)<=16 else None
        return result
    def record_request(self,kind):
        with self.telemetry_lock:self.transport_counts[kind]=self.transport_counts.get(kind,0)+1
    def record_response(self,status,headers):
        safe=self.safe_headers(headers)
        with self.telemetry_lock:
            key=str(status);self.response_counts[key]=self.response_counts.get(key,0)+1
            if self.first_headers is None:self.first_headers=safe
            self.last_headers=safe
    def telemetry(self):
        with self.telemetry_lock:
            data={"credential":"product-workflow","admission":self.admission,
                  "transportAttempts":dict(self.transport_counts),"responses":dict(self.response_counts),
                  "totalTransportAttempts":sum(self.transport_counts.values()),
                  "firstHeaders":self.first_headers,"lastHeaders":self.last_headers,
                  "exclusiveReservation":False,"retryEnabled":False}
        data["budget"]=self.budget.snapshot() if self.budget is not None else None
        return data
    def enforce_response_buffer(self,headers):
        remaining=self.safe_headers(headers)["X-RateLimit-Remaining"]
        if remaining is None or remaining<256:
            self._quota_exhausted.set()
            raise QuotaDeferred("missing or depleted REST headroom; further requests blocked")
    def call(self,method,path,query=None,body=None):
        if method=="GET":
            allowed=(re.fullmatch(r"/pulls/[0-9]+",path) or path=="/actions/runs" or re.fullmatch(r"/actions/runs/[0-9]+/attempts/[0-9]+(?:/jobs)?",path) or path==INBOX)
            if not allowed or body is not None: raise ValueError("read scope denied")
        elif method!="POST" or path!=INBOX or query is not None or not isinstance(body,str) or len(body)>3000:
            raise ValueError("write scope denied")
        if self._quota_exhausted.is_set():
            raise RuntimeError("GitHub primary REST quota exhausted; defer remaining reads")
        if self.budget is not None:self.budget.claim(self.category)
        q=("?"+urlencode(query)) if query else ""
        req=Request(BASE+path+q,method=method,headers={"Authorization":"Bearer "+self.token,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"},data=None if body is None else json.dumps({"body":body}).encode())
        kind=("attemptJobs" if re.fullmatch(r"/actions/runs/[0-9]+/attempts/[0-9]+/jobs",path)
              else "attempt" if re.fullmatch(r"/actions/runs/[0-9]+/attempts/[0-9]+",path)
              else "inventory" if path=="/actions/runs" else "inbox" if path==INBOX else "pull")
        if self.budget is not None:self.record_request(self.category+":"+kind)
        try:
            with build_opener(NoRedirect()).open(req,timeout=30) as r:
                if self.budget is not None:
                    self.record_response(r.status,r.headers)
                    self.budget.observe(r.headers)
                    self.enforce_response_buffer(r.headers)
                if r.headers.get("X-RateLimit-Remaining")=="0":
                    self._quota_exhausted.set()
                raw=r.read(8_000_001)
                if len(raw)>8_000_000: raise ValueError("oversize GitHub result")
                return json.loads(raw)
        except HTTPError as exc:
            if self.budget is not None:
                self.record_response(exc.code,exc.headers)
                if exc.headers:self.budget.observe(exc.headers)
                # Any ambiguous forbidden/secondary-limit response is fail
                # closed for budgeted evidence; it is not permission proof.
                if exc.code in (403,429) or (exc.headers and exc.headers.get("Retry-After") is not None):
                    self._quota_exhausted.set()
                    raise QuotaDeferred("REST denied or rate limited; no further requests") from None
                self.enforce_response_buffer(exc.headers)
            if exc.code in (403,429) and exc.headers and exc.headers.get("X-RateLimit-Remaining")=="0":
                self._quota_exhausted.set()
                reset=exc.headers.get("X-RateLimit-Reset","")
                print("SUPERVISOR CORE QUOTA EXHAUSTED:",json.dumps({"status":exc.code,
                    "reset":int(reset) if reset.isdecimal() else None,"furtherRequests":False}),flush=True)
            raise
def validated_jobs(api,run_id,attempt,sha,*,allow_empty_cancelled=False):
    result=api.call("GET",f"/actions/runs/{run_id}/attempts/{attempt}/jobs",{"per_page":100})
    jobs=result.get("jobs",[])
    if not isinstance(jobs,list) or (not jobs and not allow_empty_cancelled) or result.get("total_count")!=len(jobs) or len(jobs)>100:
        raise ValueError("job coverage incomplete")
    if any(j.get("run_id")!=run_id or j.get("run_attempt")!=attempt or j.get("head_sha")!=sha or type(j.get("id")) is not int or j["id"]<1 or j.get("status")!="completed" for j in jobs):
        raise ValueError("job identity mismatch")
    if len({j["id"] for j in jobs})!=len(jobs):
        raise ValueError("duplicate job identity")
    return jobs

def collect(api,track,only_workflow=None):
    issue,pr,branch,label=track
    p=api.call("GET",f"/pulls/{pr}")
    head=p.get("head",{});sha=head.get("sha","")
    if p.get("number")!=pr or head.get("ref")!=branch or head.get("repo",{}).get("full_name")!=REPO or not SHA.fullmatch(sha):
        raise ValueError("PR identity mismatch")
    out=dict(issue=issue,pr=pr,branch=branch,label=label,head=sha,state=p.get("state"),runs=[])
    if out["state"]!="open": return out
    result=api.call("GET","/actions/runs",{"head_sha":sha,"per_page":100})
    runs=result.get("workflow_runs",[])
    if result.get("total_count")!=len(runs) or len(runs)>100: raise ValueError("run coverage incomplete")
    for r in runs:
        if r.get("name")=="Engineering GitHub supervisor": continue
        if (r.get("head_sha")!=sha or r.get("head_branch")!=branch or r.get("repository",{}).get("full_name")!=REPO or r.get("head_repository",{}).get("full_name")!=REPO): continue
        if not all(type(r.get(k)) is int and r[k]>0 for k in ("id","run_attempt","workflow_id")): raise ValueError("invalid run identity")
        if only_workflow is not None and r["workflow_id"]!=only_workflow: continue
        # Only most recent run for each workflow at current exact head.
        rec=dict(id=r["id"],attempt=r["run_attempt"],workflow=r["workflow_id"],status=r["status"],conclusion=r.get("conclusion"),event_trigger=r.get("name") in EVENT_WORKFLOWS)
        out["runs"].append(rec)
    unique={}
    for r in sorted(out["runs"],key=lambda r:r["id"],reverse=True): unique.setdefault(r["workflow"],r)
    out["runs"]=list(unique.values())
    for r in out["runs"]:
        if r["status"]!="completed": continue
        jobs=validated_jobs(api,r["id"],r["attempt"],sha)
        r["jobs"]=len(jobs);r["passed"]=sum(x.get("conclusion")=="success" for x in jobs)
        r["failed_jobs"]=[x["id"] for x in jobs if x.get("conclusion") in FAILURES]
    return out
def key(t,r):
    return f"<!-- eg-supervisor:{r['id']}:{r['attempt']}:{t['head']} -->"
def candidates(tracks):
    return [(t,r) for t in tracks for r in t["runs"] if r["status"]=="completed" and r.get("conclusion") in FAILURES]
def existing(api):
    seen=set()
    for page in range(1,11):
        rows=api.call("GET",INBOX,{"per_page":100,"page":page})
        if not isinstance(rows,list): raise ValueError("invalid inbox response")
        for row in rows:
            if row.get("user",{}).get("login")=="github-actions[bot]":
                seen.update(re.findall(r"<!-- eg-supervisor:[0-9]+:[0-9]+:[a-f0-9]{40} -->",row.get("body","")))
        if len(rows)<100: return seen
    raise ValueError("inbox pagination incomplete")
def publish(api,tracks):
    seen=existing(api);sent=0
    for t,r in candidates(tracks):
        marker=key(t,r)
        if marker in seen: continue
        # Reconcile immediately before publishing; do not act on a stale head,
        # closed PR, superseded run or changed attempt. GitHub's separate
        # GET/POST calls are not atomic; the record remains exact-head evidence.
        track=next(x for x in TRACKS if x[1]==t["pr"])
        current=collect(api,track,only_workflow=r['workflow'])
        if current["state"]!="open" or current["head"]!=t["head"] or r not in current["runs"]:
            continue
        ids=", ".join(str(x) for x in r["failed_jobs"]) or "none recorded"
        body=f"{marker}\n**GitHub supervisor — CI triage required**\n\n{t['label']} · [PR #{t['pr']}]({WEB}/pull/{t['pr']}) · [issue #{t['issue']}]({WEB}/issues/{t['issue']}) · [run {r['id']}]({WEB}/actions/runs/{r['id']}) · attempt {r['attempt']} · head `{t['head']}`.\n\nTerminal conclusion: {r['conclusion']}. Failed jobs: {ids}.\n\nNext action: owning engineer reviews exact evidence and executes authorized correction; no automatic retry, model promotion or release. This is a triage record, not a new acceptance claim or a request for owner action."
        reply=api.call("POST",INBOX,body=body)
        if type(reply.get("id")) is not int or reply.get("user",{}).get("login")!="github-actions[bot]" or marker not in reply.get("body",""):
            raise ValueError("unverified publication")
        seen.add(marker);sent+=1
    return sent
def collect_all(api):
    # Independent workstreams must continue when another track cannot be verified.
    # Never retain exception messages, substitute fake evidence, or publish failed reads.
    def collect_one(track):
        try:
            return True, collect(api,track)
        except Exception:
            return False, track[1]
    with cf.ThreadPoolExecutor(max_workers=4) as pool:
        rows=list(pool.map(collect_one,TRACKS))
    return [value for ok,value in rows if ok],[value for ok,value in rows if not ok]

def summary(tracks,unverified=()):
    lines=["# Elephant Gateway engineering supervisor","Exact current PR-head CI only. Green CI is not backlog acceptance.","Latest-state reconciliation only: pending workflow runs may be replaced; this is not guaranteed delivery of every intermediate run or attempt.","| Track | PR | Head | CI evidence |","|---|---|---|---|"]
    for t in tracks:
        desc=[]
        if t["state"]!="open": desc.append("Assigned PR closed; assignment map needs review")
        for r in t["runs"]:
            label=r.get("conclusion") or r["status"]
            if r.get("jobs") is not None: label+=f" ({r['passed']}/{r['jobs']} jobs successful; skipped included in denominator)"
            if not r.get("event_trigger"): label+="; scheduled reconciliation only (workflow outside event allowlist)"
            desc.append(f"[{label}]({WEB}/actions/runs/{r['id']})")
        lines.append(f"| {t['label']} | [#{t['pr']}]({WEB}/pull/{t['pr']}) | `{t['head'][:12]}` | {'; '.join(desc) or 'No exact-head run observed'} |")
    if unverified:
        lines.extend(["","**Incomplete coverage:** "+", ".join(f"PR #{n}" for n in unverified)+". No acceptance evidence was inferred for these tracks."])
    lines+=["","[Central exception inbox]("+WEB+"/issues/96). Source and release writes prohibited. Unfamiliar corrections remain with engineering."]
    return "\n".join(lines)+"\n"
def verify_completed_event(api,event):
    """Reconcile a terminal event with current PR head and exact API attempt.
    No event-provided code, artifact, URL, command or credential is consumed.
    """
    if event.get("action")!="completed" or event.get("repository",{}).get("full_name")!=REPO:
        raise ValueError("unexpected completion event")
    run=event.get("workflow_run",{})
    branch=run.get("head_branch")
    track=next((t for t in TRACKS if t[2]==branch),None)
    if not track or run.get("head_repository",{}).get("full_name")!=REPO or run.get("repository",{}).get("full_name")!=REPO:
        raise ValueError("event repository or branch denied")
    if run.get("name")=="Engineering GitHub supervisor" or run.get("status")!="completed":
        raise ValueError("invalid terminal event")
    if not all(type(run.get(k)) is int and run[k]>0 for k in ("id","run_attempt","workflow_id")):
        raise ValueError("invalid event run identity")
    sha=run.get("head_sha","")
    if not isinstance(sha,str) or not SHA.fullmatch(sha):
        raise ValueError("invalid event SHA")
    attempt=f"/actions/runs/{run['id']}/attempts/{run['run_attempt']}"
    actual=api.call("GET",attempt)
    fields=("id","run_attempt","workflow_id","head_sha","head_branch","status","conclusion")
    if any(actual.get(k)!=run.get(k) for k in fields) or actual.get("repository",{}).get("full_name")!=REPO or actual.get("head_repository",{}).get("full_name")!=REPO:
        raise ValueError("event attempt mismatch")
    p=api.call("GET",f"/pulls/{track[1]}")
    head=p.get("head",{})
    if p.get("number")!=track[1] or head.get("ref")!=branch or head.get("repo",{}).get("full_name")!=REPO:
        raise ValueError("event PR identity mismatch")
    if p.get("state")!="open" or head.get("sha")!=sha:
        return dict(pr=track[1],id=run["id"],attempt=run["run_attempt"],head=sha,disposition="stale-or-closed")
    jobs=validated_jobs(api,run["id"],run["run_attempt"],sha)
    passed=sum(j.get("conclusion")=="success" for j in jobs)
    skipped=sum(j.get("conclusion")=="skipped" for j in jobs)
    if run.get("conclusion")=="success":
        disposition="verify-required-acceptance-evidence"
    elif run.get("conclusion") in FAILURES:
        disposition="triage-required"
    else:
        disposition="nonpassing-terminal-review"
    return dict(pr=track[1],id=run["id"],attempt=run["run_attempt"],head=sha,disposition=disposition,jobs=len(jobs),passed=passed,skipped=skipped)


# EG96: repository-wide terminal exception reconciliation. The fixed floor
# never advances automatically; API coverage limits fail closed.
def repository_failures(api,since):
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z",since):
        raise ValueError("invalid reconciliation boundary")
    seen={}
    for conclusion in sorted(FAILURES):
        expected=None; count=0
        for page in range(1,11):
            response=api.call("GET","/actions/runs",{"status":conclusion,"created":">="+since,"per_page":100,"page":page})
            rows=response.get("workflow_runs")
            total=response.get("total_count")
            if not isinstance(rows,list) or type(total) is not int or total<0 or total>1000 or len(rows)>100:
                raise ValueError("repository coverage incomplete")
            if expected is None: expected=total
            if expected!=total: raise ValueError("repository run inventory changed")
            count+=len(rows)
            for r in rows:
                if r.get("name")=="Engineering GitHub supervisor": continue
                if any(r.get(k,{}).get("full_name")!=REPO for k in ("repository","head_repository")): continue
                if r.get("status")!="completed" or r.get("conclusion")!=conclusion:
                    raise ValueError("terminal inventory mismatch")
                if not all(type(r.get(k)) is int and r[k]>0 for k in ("id","run_attempt","workflow_id")) or not SHA.fullmatch(r.get("head_sha","")):
                    raise ValueError("invalid repository run identity")
                k=(r["id"],r["run_attempt"],r["head_sha"])
                if k in seen: raise ValueError("duplicate repository run identity")
                seen[k]=r
            if len(rows)<100 or count==total: break
        if count!=expected: raise ValueError("repository pagination incomplete")
    return list(seen.values())

def repository_receipt(api,r):
    actual=api.call("GET",f"/actions/runs/{r['id']}/attempts/{r['run_attempt']}")
    fields=("id","run_attempt","workflow_id","head_sha","head_branch","status","conclusion","event","name")
    if any(actual.get(k)!=r.get(k) for k in fields) or any(actual.get(k,{}).get("full_name")!=REPO for k in ("repository","head_repository")):
        raise ValueError("repository attempt mismatch")
    if actual.get("status")!="completed" or actual.get("conclusion") not in FAILURES:
        raise ValueError("not a terminal failure")
    jobs=validated_jobs(api,r["id"],r["run_attempt"],r["head_sha"],allow_empty_cancelled=actual["conclusion"]=="cancelled")
    branch=r.get("head_branch")
    track=next((t for t in TRACKS if t[2]==branch),None)
    issue=track[0] if track else 78 if isinstance(branch,str) and branch in {"repair/bonsai2-general","repair/qwen25-general","repair/qwen35-08b-litert","repair/ministral3-performance"} else 96
    return dict(issue=issue,id=r["id"],attempt=r["run_attempt"],head=r["head_sha"],conclusion=r["conclusion"],job_count=len(jobs),classification="cancelled-with-no-jobs" if not jobs else "terminal-jobs-verified",failed_jobs=[j["id"] for j in jobs if j.get("conclusion") in FAILURES])

def publish_repository_receipt(api,e,known):
    """Publish one independently verified terminal receipt, not a current acceptance claim."""
    marker=f"<!-- eg-supervisor:{e['id']}:{e['attempt']}:{e['head']} -->"
    if marker in known: return 0
    jobs=", ".join(str(j) for j in e["failed_jobs"]) or "none recorded"
    body=f"{marker}\n**Repository CI exception — terminal receipt**\n\n[Source issue #{e['issue']}]({WEB}/issues/{e['issue']}) · [run {e['id']}]({WEB}/actions/runs/{e['id']}) · attempt {e['attempt']} · head `{e['head']}`.\n\nConclusion: {e['conclusion']}. Classification: {e['classification']}. Jobs: {e['job_count']}. Failed jobs: {jobs}. Historical exact-attempt evidence only; current impact, remediation and owner intervention require source-track review. No automatic retries or acceptance."
    reply=api.call("POST",INBOX,body=body)
    if type(reply.get("id")) is not int or reply.get("user",{}).get("login")!="github-actions[bot]" or marker not in reply.get("body",""):
        raise ValueError("unverified repository publication")
    known.add(marker);return 1

def historical_identity(r):
    fields=("id","run_attempt","head_sha","workflow_id","head_branch","status","conclusion","event","name")
    if (any(type(r.get(k)) is not int or r[k]<=0 for k in ("id","run_attempt","workflow_id"))
        or not isinstance(r.get("head_sha"),str) or not SHA.fullmatch(r["head_sha"])
        or r.get("status")!="completed" or r.get("conclusion") not in FAILURES
        or any(r.get(k,{}).get("full_name")!=REPO for k in ("repository","head_repository"))
        or any(not isinstance(r.get(k),str) or not r[k] or len(r[k])>300 for k in ("head_branch","event","name"))):
        raise ValueError("invalid cached historical identity")
    return {k:r[k] for k in fields}

def valid_cached_receipt(identity,e):
    fields={"issue","id","attempt","head","conclusion","job_count","classification","failed_jobs"}
    return (type(e) is dict and set(e)==fields and type(e["issue"]) is int and e["issue"]>0
        and type(e["id"]) is int and e["id"]==identity["id"] and type(e["attempt"]) is int
        and e["attempt"]==identity["run_attempt"] and e["head"]==identity["head_sha"]
        and e["conclusion"]==identity["conclusion"] and type(e["job_count"]) is int and 0<=e["job_count"]<=100
        and type(e["failed_jobs"]) is list and len(e["failed_jobs"])<=e["job_count"]
        and all(type(j) is int and j>0 for j in e["failed_jobs"]) and len(set(e["failed_jobs"]))==len(e["failed_jobs"])
        and ((e["job_count"]>0 and e["classification"]=="terminal-jobs-verified")
             or (e["job_count"]==0 and e["conclusion"]=="cancelled" and e["classification"]=="cancelled-with-no-jobs")))

class HistoricalReceiptCache:
    """Candidate private-ledger adapter. Historical triage only, never acceptance.
    Caller must supply the independently qualified restricted CAS store. No
    credentials, environment activation, or public Actions cache fallback here.
    """
    FIELD="historicalReceiptCacheV1"
    LIMIT=512
    def __init__(self,store):
        self.store=store;self.pending={}
        state,_=store.load();self.rows=self._rows(state)
    @classmethod
    def _rows(cls,state):
        rows=state.get(cls.FIELD,{})
        if type(rows) is not dict or len(rows)>cls.LIMIT:
            raise ValueError("invalid historical cache capacity")
        for key,entry in rows.items():
            if (type(entry) is not dict or set(entry)!={"identity","receipt"}
                or type(entry["identity"]) is not dict
                or historical_identity(dict(entry["identity"],repository={"full_name":REPO},head_repository={"full_name":REPO}))!=entry["identity"]
                or key!=cls._key(entry["identity"]) or not valid_cached_receipt(entry["identity"],entry["receipt"])):
                raise ValueError("invalid historical cache record")
        return copy.deepcopy(rows)
    @staticmethod
    def _key(i):
        return f"{i['id']}:{i['run_attempt']}:{i['head_sha']}"
    def lookup(self,r):
        i=historical_identity(r);entry=self.pending.get(self._key(i),self.rows.get(self._key(i)))
        if entry is None or entry["identity"]!=i:return None
        return copy.deepcopy(entry["receipt"])
    def remember(self,r,e):
        i=historical_identity(r)
        if not valid_cached_receipt(i,e):raise ValueError("invalid historical receipt")
        key=self._key(i);entry={"identity":i,"receipt":copy.deepcopy(e)}
        prior=self.pending.get(key,self.rows.get(key))
        if prior is not None and prior!=entry:raise ValueError("historical receipt conflict")
        if prior is None:self.pending[key]=entry
    def flush(self):
        if not self.pending:return False
        # Lazy import keeps the supervisor standalone until restricted private
        # state integration is independently accepted.
        from ledger import Conflict
        for _ in range(3):
            state,blob=self.store.load();rows=self._rows(state)
            for k,v in self.pending.items():
                if k in rows and rows[k]!=v:raise ValueError("historical cache CAS conflict")
                rows[k]=v
            if len(rows)>self.LIMIT:raise QuotaDeferred("historical cache capacity requires audit; no automatic eviction")
            updated=copy.deepcopy(state);updated[self.FIELD]=rows;updated["revision"]+=1
            try:self.store.save(state,blob,updated)
            except Conflict:continue
            self.rows=rows;self.pending.clear();return True
        raise Conflict("historical cache CAS retry exhausted")

def repository_intake(api,since,write=False,*,max_verifications=None,cache=None):
    rows=repository_failures(api,since)
    known=existing(api)
    receipts=[];published=0;unverified=[];deferred=[];unexamined=[]
    attempts=0;cache_hits=0
    pending=[r for r in rows if f"<!-- eg-supervisor:{r['id']}:{r['run_attempt']}:{r['head_sha']} -->" not in known]
    pending.sort(key=lambda r:(r["id"],r["run_attempt"],r["head_sha"]))
    print("EG96 INVENTORY:",len(rows),"NEW EXACT ATTEMPTS:",len(pending),flush=True)
    for r in pending:
        identity=dict(id=r["id"],attempt=r["run_attempt"],head=r["head_sha"])
        e=cache.lookup(r) if cache is not None else None
        # Cache hits may preserve historical triage evidence, but never grant
        # publication or current acceptance without fresh authenticated reads.
        if e is not None and (not write or published>=MAX_HISTORICAL_PUBLICATIONS):
            cache_hits+=1
        else:
            if max_verifications is not None and attempts>=max_verifications:
                unexamined.append(identity);continue
            attempts+=1
            try:e=repository_receipt(api,r)
            except QuotaDeferred:
                unexamined.append(identity);continue
            except Exception:
                unverified.append(r["id"]);continue
            if cache is not None:cache.remember(r,e)
        receipts.append(e)
        if write and published<MAX_HISTORICAL_PUBLICATIONS:
            published+=publish_repository_receipt(api,e,known)
        else:deferred.append(identity)
    if cache is not None:cache.flush()
    return dict(inventory=len(rows),new_receipts=receipts,published=published,unverified=unverified,
                deferred=deferred,unexamined=unexamined,verification_attempts=attempts,cache_hits=cache_hits,
                publication_limit=MAX_HISTORICAL_PUBLICATIONS,publication_enabled=write,window_delivery_guaranteed=False,
                reconciliation_since=since,automatic_expiry=False)

def bounded_repository_intake(api,since,*,write=False,cache=None):
    """Shared bounded entry point for supervisor and read-only evidence."""
    if getattr(api,"budget",None) is None:
        raise ValueError("bounded reconciliation requires authenticated request budget")
    api.category="historical"
    return repository_intake(api,since,write=write,max_verifications=12,cache=cache)


def persistent_historical_reconciliation(api,since,store):
    """No publication and no acceptance promotion from the durable cache."""
    return bounded_repository_intake(api,since,write=False,cache=HistoricalReceiptCache(store))

def cache_job():
    # Only an explicitly approved protected scheduled/manual job may supply
    # production state credentials. No cache secret in the ordinary supervisor.
    if (os.environ.get("GITHUB_REPOSITORY")!=REPO or os.environ.get("GITHUB_EVENT_NAME") not in {"schedule","workflow_dispatch"}
        or os.environ.get("EG94_HISTORICAL_CACHE_APPROVED")!="true"
        or os.environ.get("EG94_STATE_MIGRATION_READY")!="true"
        or os.environ.get("EG94_HOSTED_INFERENCE_APPROVED")!="false"):
        raise ValueError("persistent historical cache not authorized")
    from state_boundary import state_store_from_env
    api=API(os.environ["GH_TOKEN"],budgeted=True)
    api.category="historical"
    # Check existing reserve before accessing the private ledger.
    if api.budget.remaining<=max(256,(api.budget.limit*90+99)//100):
        raise QuotaDeferred("historical cache reconciliation deferred before state access")
    store=state_store_from_env(writable=True)
    from rest_quota import Coordinator
    # Exact trusted job identity. Do not infer attribution for other jobs or
    # ChatGPT connector traffic. Admission requires a durable CAS grant.
    if os.environ.get("GITHUB_JOB")!="historical-cache":
        raise ValueError("wrong shared quota reservation owner")
    identity=os.environ["GITHUB_RUN_ID"]+":"+os.environ["GITHUB_RUN_ATTEMPT"]+":historical-cache"
    head=os.environ["GITHUB_SHA"]
    coordinator=Coordinator(store)
    # The first admission remains before private state access. Capture a
    # ledger watermark, then take a second authenticated reading once, not
    # polling. Intervening settlements on CAS retries must remain chargeable.
    print("SUPERVISOR CACHE INITIAL ADMISSION:",json.dumps(api.telemetry(),sort_keys=True),flush=True)
    def measure():
        nonlocal api
        api=API(os.environ["GH_TOKEN"],budgeted=True)
        api.category="historical"
        print("SUPERVISOR CACHE BOUND ADMISSION:",json.dumps(api.admission,sort_keys=True),flush=True)
        return {"limit":api.budget.limit,"remaining":api.budget.remaining,"reset":api.budget.reset}
    snapshot=coordinator.capture(measure)
    grant=coordinator.reserve(identity,"historical-cache",head,"historical",snapshot)
    api.budget.restrict("historical",grant)
    try:
        result=persistent_historical_reconciliation(api,historical_reconciliation_start(),store)
        print("EG96 PERSISTENT HISTORICAL INTAKE:",json.dumps(result,sort_keys=True),flush=True)
        with open(os.environ["GITHUB_STEP_SUMMARY"],"a") as f:
            f.write(json.dumps(result,sort_keys=True)+"\n")
        # Settle only after normal bounded intake and exact transport accounting.
        # Exceptions/cancellation leave the grant held for independent audit.
        telemetry=api.telemetry()
        attempts=sum(v for k,v in telemetry["transportAttempts"].items() if k.startswith("historical:"))
        if attempts!=api.budget.snapshot()["requests"]["historical"]:
            raise ValueError("ambiguous historical consumption; reservation retained")
        coordinator.settle(identity,"historical-cache",head,attempts)
        print("SHARED REST RESERVATION:",json.dumps({"actor":"historical-cache","identity":identity,"granted":grant,"consumed":attempts},sort_keys=True),flush=True)
        if result["unexamined"] or result["unverified"]:
            raise QuotaDeferred("historical coverage incomplete; durable verified receipts retained")
    finally:
        print("SUPERVISOR CACHE API BUDGET:",json.dumps(api.telemetry(),sort_keys=True),flush=True)

def main():
    if os.environ.get("GITHUB_REPOSITORY")!=REPO or os.environ.get("GITHUB_EVENT_NAME") not in {"push","schedule","workflow_run","workflow_dispatch"}: raise ValueError("wrong execution scope")
    api=API(os.environ["GH_TOKEN"],budgeted=True)
    event_error=False
    event_track=None
    event_workflow=None
    if os.environ.get("GITHUB_EVENT_NAME")=="workflow_run":
        try:
            with open(os.environ["GITHUB_EVENT_PATH"],"rb") as f:
                raw=f.read(8_000_001)
            if len(raw)>8_000_000: raise ValueError("oversize event")
            event=json.loads(raw)
            evidence=verify_completed_event(api,event)
            event_track=next(t for t in TRACKS if t[1]==evidence["pr"])
            event_workflow=event["workflow_run"]["workflow_id"]
            print("SUPERVISOR EVENT:",json.dumps(evidence,sort_keys=True))
            with open(os.environ["GITHUB_STEP_SUMMARY"],"a") as f:
                f.write("## Verified triggering event\n\n`"+json.dumps(evidence,sort_keys=True)+"`\n\nNo automatic acceptance or source mutation.\n\n")
        except Exception:
            event_error=True
            print("SUPERVISOR EVENT NOT VERIFIED; full reconciliation deferred to existing schedule")
    if os.environ["GITHUB_EVENT_NAME"]=="workflow_run":
        # Do not multiply every completion by all 12 track reconciliations.
        # Existing scheduled/manual invocation retains full inventory coverage.
        tracks=[];unverified=[]
        if event_track is not None:
            try:tracks=[collect(api,event_track,only_workflow=event_workflow)]
            except Exception:unverified=[event_track[1]]
        print("SUPERVISOR EVENT SCOPE: triggering track only; other tracks retain scheduled reconciliation",flush=True)
    else:tracks,unverified=collect_all(api)
    print(summary(tracks,unverified),flush=True)
    with open(os.environ["GITHUB_STEP_SUMMARY"],"a") as f: f.write(summary(tracks,unverified))
    print("SUPERVISOR TRACKS:",len(tracks),"TERMINAL TRIAGE:",len(candidates(tracks)),flush=True)
    if os.environ.get("PUBLISH_INBOX")=="true":
        n=publish(api,tracks);print("SUPERVISOR PUBLISHED:",n,flush=True)
        assert publish(api,tracks)==0,"duplicate publication"
        print("SUPERVISOR DEDUPLICATION PASS")
    if os.environ.get("REPOSITORY_INTAKE")=="true":
        since=historical_reconciliation_start()
        # Default to evidence collection. Historical writes need separate opt-in
        # and only scheduled or manually dispatched default-branch execution.
        historical_write=(os.environ["GITHUB_EVENT_NAME"] in {"schedule","workflow_dispatch"}
                          and os.environ.get("PUBLISH_REPOSITORY_INBOX")=="true")
        # Keep the fixed reconciliation floor and explicitly enumerate all
        # budget-deferred identities. No silent age-out or inferred coverage.
        result=bounded_repository_intake(api,since,write=historical_write)
        print("EG96 REPOSITORY INTAKE:",json.dumps(result,sort_keys=True))
        with open(os.environ["GITHUB_STEP_SUMMARY"],"a") as f:
            f.write("\n## EG96 repository terminal intake (fixed reconciliation floor; no automatic expiry)\n\n"+json.dumps(result,sort_keys=True)+"\n")
        print("EG96 DEFERRED:",len(result["deferred"]),"PUBLICATION CAP:",result["publication_limit"],flush=True)
        if result["unverified"] or result["unexamined"]:event_error=True
    print("SUPERVISOR API BUDGET:",json.dumps(api.budget.snapshot(),sort_keys=True),flush=True)
    if unverified or event_error:
        raise RuntimeError("One or more tracks or triggering event could not be verified; successful independent work preserved")
if __name__=="__main__": main()
