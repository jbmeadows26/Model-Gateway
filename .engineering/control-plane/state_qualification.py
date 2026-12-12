"""Opt-in state-token qualification, not live migration. No provider contact."""
import base64
import copy
import json
import os
import time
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
            return r.status,json.loads(raw)
    except HTTPError as exc:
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


def qualify(head,product,reader,writer,api=request):
    verify_current_candidate(api,product,head)
    check_environment(api,product)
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
    def save(previous_sha,updated,allowed):
        validate(updated)
        body=payload(DISPOSABLE,previous_sha,(json.dumps(updated,sort_keys=True,indent=2)+"\n").encode())
        return expect(api,writer,"PUT",STATE+LOCK,allowed,body)
    save(sha,initial,{200})
    new_sha,new_raw=object_at(api,writer,STATE,NAMES[-1],DISPOSABLE)
    if json.loads(new_raw)!=initial or new_sha==sha: raise ValueError("reset not persisted")
    now=int(time.time())
    a=claim(initial,"restricted-qualification-a",head,now)
    b=claim(initial,"restricted-qualification-b",head,now)
    save(new_sha,a,{200});save(new_sha,b,{409,422})
    winning_sha,winning_raw=object_at(api,reader,STATE,NAMES[-1],DISPOSABLE)
    winning=json.loads(winning_raw)
    if winning!=a or plan(winning,now)["action"]!="busy": raise ValueError("winning lease not preserved")
    released=fail(winning,a["lease"]["owner"],a["lease"]["nonce"],head,now)
    save(winning_sha,released,{200})
    final_sha,final_raw=object_at(api,reader,STATE,NAMES[-1],DISPOSABLE)
    if json.loads(final_raw)!=released or released["lease"] is not None or final_sha==winning_sha:
        raise ValueError("disposable release not persisted")
    for name,expected in snapshot.items():
        if object_at(api,product,PRODUCT,name,LEGACY)!=expected or object_at(api,reader,STATE,name,LEGACY)!=expected:
            raise ValueError("live or staged state changed during qualification")
    verify_current_candidate(api,product,head)
    return {"exactHead":head,"snapshotFiles":4,"denialControls":5,
            "disposableCAS":True,"finalRevision":released["revision"],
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
