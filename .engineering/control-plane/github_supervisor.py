"""GitHub-only deterministic supervisor. No inference, source writes or releases."""
import concurrent.futures as cf
import json
import os
import re
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.parse import urlencode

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
)
SHA=re.compile(r"[0-9a-f]{40}")
FAILURES={"failure","cancelled","timed_out","action_required","startup_failure","stale"}
INBOX="/issues/96/comments"
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): raise ValueError("redirect denied")
class API:
    def __init__(self,token):
        if not token: raise ValueError("missing scoped GitHub token")
        self.token=token
    def call(self,method,path,query=None,body=None):
        if method=="GET":
            allowed=(re.fullmatch(r"/pulls/[0-9]+",path) or path=="/actions/runs" or re.fullmatch(r"/actions/runs/[0-9]+/attempts/[0-9]+/jobs",path) or path==INBOX)
            if not allowed or body is not None: raise ValueError("read scope denied")
        elif method!="POST" or path!=INBOX or query is not None or not isinstance(body,str) or len(body)>3000:
            raise ValueError("write scope denied")
        q=("?"+urlencode(query)) if query else ""
        req=Request(BASE+path+q,method=method,headers={"Authorization":"Bearer "+self.token,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"},data=None if body is None else json.dumps({"body":body}).encode())
        with build_opener(NoRedirect()).open(req,timeout=30) as r:
            raw=r.read(8_000_001)
            if len(raw)>8_000_000: raise ValueError("oversize GitHub result")
            return json.loads(raw)
def collect(api,track):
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
        # Only most recent run for each workflow at current exact head.
        rec=dict(id=r["id"],attempt=r["run_attempt"],workflow=r["workflow_id"],status=r["status"],conclusion=r.get("conclusion"))
        out["runs"].append(rec)
    unique={}
    for r in sorted(out["runs"],key=lambda r:r["id"],reverse=True): unique.setdefault(r["workflow"],r)
    out["runs"]=list(unique.values())
    for r in out["runs"]:
        if r["status"]!="completed": continue
        j=api.call("GET",f"/actions/runs/{r['id']}/attempts/{r['attempt']}/jobs",{"per_page":100})
        jobs=j.get("jobs",[])
        if j.get("total_count")!=len(jobs) or len(jobs)>100: raise ValueError("job coverage incomplete")
        if any(x.get("run_id")!=r["id"] or x.get("run_attempt")!=r["attempt"] or x.get("head_sha")!=sha or type(x.get("id")) is not int or x.get("status")!="completed" for x in jobs):
            raise ValueError("job identity mismatch")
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
    lines=["# Elephant Gateway engineering supervisor","Exact current PR-head CI only. Green CI is not backlog acceptance.","| Track | PR | Head | CI evidence |","|---|---|---|---|"]
    for t in tracks:
        desc=[]
        for r in t["runs"]:
            label=r.get("conclusion") or r["status"]
            if r.get("jobs") is not None: label+=f" ({r['passed']}/{r['jobs']} jobs successful; skipped included in denominator)"
            desc.append(f"[{label}]({WEB}/actions/runs/{r['id']})")
        lines.append(f"| {t['label']} | [#{t['pr']}]({WEB}/pull/{t['pr']}) | `{t['head'][:12]}` | {'; '.join(desc) or 'No exact-head run observed'} |")
    if unverified:
        lines.extend(["","**Incomplete coverage:** "+", ".join(f"PR #{n}" for n in unverified)+". No acceptance evidence was inferred for these tracks."])
    lines+=["","[Central exception inbox]("+WEB+"/issues/96). Source and release writes prohibited. Unfamiliar corrections remain with engineering."]
    return "\n".join(lines)+"\n"
def main():
    if os.environ.get("GITHUB_REPOSITORY")!=REPO or os.environ.get("GITHUB_EVENT_NAME") not in {"push","schedule","workflow_run","workflow_dispatch"}: raise ValueError("wrong execution scope")
    api=API(os.environ["GH_TOKEN"])
    tracks,unverified=collect_all(api)
    print(summary(tracks,unverified))
    with open(os.environ["GITHUB_STEP_SUMMARY"],"a") as f: f.write(summary(tracks,unverified))
    print("SUPERVISOR TRACKS:",len(tracks),"TERMINAL TRIAGE:",len(candidates(tracks)))
    if os.environ.get("PUBLISH_INBOX")=="true":
        n=publish(api,tracks);print("SUPERVISOR PUBLISHED:",n)
        assert publish(api,tracks)==0,"duplicate publication"
        print("SUPERVISOR DEDUPLICATION PASS")
    if unverified:
        raise RuntimeError("One or more tracks could not be verified; successful independent work preserved")
if __name__=="__main__": main()
