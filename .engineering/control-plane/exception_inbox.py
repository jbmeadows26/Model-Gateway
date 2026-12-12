"""Publish sanitized, verified unresolved EG94 events to the single owner inbox.
No log text, customer data, model prompts, secrets, or source mutations.
"""
import base64
import json
import os
import re
from urllib.request import Request, build_opener
from ledger import GitHubStore, NoRedirect, SHA, API_BASE
from ci_event_router import STATE, capture, STEPS

INBOX=API_BASE+"/issues/96/comments"
WEB="https://github.com/jbmeadows26/Model-Gateway"
DECISIONS={"audit_preflight","audit_native_execution_or_quality","audit_acceptance_failure","audit_execution_failure"}
CONCLUSIONS={"failure","cancelled","timed_out","action_required","neutral","stale","startup_failure"}

def pending(s):
    if s.get("schema")!=1 or s.get("task")!="EG94-ledger-missing-lease" or type(s.get("revision")) is not int:
        raise ValueError("invalid state")
    events=s.get("cpuQualificationEvents",[])
    if not isinstance(events,list) or len(events)>64:
        raise ValueError("invalid event queue")
    out=[]
    keys=set()
    for e in events:
        if not all(type(e.get(k)) is int and e[k]>0 for k in ("run","job","attempt")) or not SHA.fullmatch(e.get("head","")):
            raise ValueError("invalid identity")
        key=(e["run"],e["attempt"],e["job"])
        if key in keys: raise ValueError("duplicate event")
        keys.add(key)
        if e.get("status")!="awaiting_engineering_audit": continue
        action=e.get("action",{})
        # Earlier failed attempts remain in state but the actual corrective job
        # is the canonical unresolved exception, not another new owner item.
        if action.get("kind")=="corrective_run_completed" and action.get("job")!=e["job"]: continue
        if e.get("name") not in STEPS or e.get("conclusion") not in CONCLUSIONS or e.get("decision") not in DECISIONS:
            raise ValueError("unrecognized terminal event")
        out.append(e)
    return out

def marker(e):
    return "<!-- eg94-exception:"+str(e["run"])+":"+str(e["attempt"])+":"+str(e["job"])+":"+e["head"]+" -->"

def message(e):
    return (marker(e)+"\n**Automated exception reconciliation — EG94**\n\n"
      +f"Source: [#94]({WEB}/issues/94) · [run {e['run']}]({WEB}/actions/runs/{e['run']}) · job {e['job']} · attempt {e['attempt']} · head `{e['head']}`.\n\n"
      +f"**Classification:** `{e['decision']}` ({e['conclusion']}).\n\n"
      +"**Status:** unresolved; owning engineer must review the evidence and select a materially distinct authorized correction. No automatic quality retry, model promotion, or production release. This reconciles any existing entry with the same source identity; it does not create a second exception.\n\n"
      +"**Owner action:** none unless a specific external prerequisite is subsequently verified.")

class Inbox:
    def __init__(self,token):
        if not token: raise ValueError("missing token")
        self.token=token
    def request(self,method,page=None,body=None):
        if method=="GET" and type(page) is int and 1<=page<=10 and body is None:
            url=INBOX+"?per_page=100&page="+str(page)
        elif method=="POST" and page is None and isinstance(body,str) and len(body)<3000:
            url=INBOX
        else: raise ValueError("inbox transport scope denied")
        req=Request(url,method=method,headers={"Authorization":"Bearer "+self.token,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"},data=None if method=="GET" else json.dumps({"body":body}).encode())
        with build_opener(NoRedirect()).open(req,timeout=20) as r:
            raw=r.read(2_000_001)
            if len(raw)>2_000_000: raise ValueError("oversized inbox response")
            return json.loads(raw)
    def existing(self):
        found=set()
        for page in range(1,11):
            items=self.request("GET",page=page)
            if not isinstance(items,list): raise ValueError("invalid comments")
            for row in items:
                if row.get("user",{}).get("login")=="github-actions[bot]":
                    found.update(re.findall(r"<!-- eg94-exception:[0-9]+:[0-9]+:[0-9]+:[a-f0-9]{40} -->",row.get("body","")))
            if len(items)<100: return found
        raise ValueError("inbox pagination requires audit")

def publish(api,inbox,s):
    rows=pending(s)
    existing=inbox.existing()
    sent=0
    for e in rows:
        actual=capture(api,(e["run"],e["head"],e["attempt"]))
        if not any(a["job"]==e["job"] and all(a.get(k)==e.get(k) for k in ("name","head","conclusion","decision","failedSteps")) for a in actual):
            raise ValueError("unverified exception evidence")
        key=marker(e)
        if key in existing: continue
        result=inbox.request("POST",body=message(e))
        if type(result.get("id")) is not int or result.get("user",{}).get("login")!="github-actions[bot]" or key not in result.get("body",""):
            raise ValueError("unverified inbox publication")
        existing.add(key);sent+=1
        print("EXCEPTION PUBLISHED:",json.dumps({"run":e["run"],"job":e["job"],"comment":result["id"],"issue":96}))
    return {"eligible":len(rows),"published":sent,"deduplicated":len(rows)-sent}

def main():
    if os.environ.get("GITHUB_REF")!="refs/heads/engineering/control-plane" or os.environ.get("GITHUB_EVENT_NAME")!="push":
        raise ValueError("wrong scope")
    from state_boundary import state_store_from_env
    token=os.environ["GH_TOKEN"];api=state_store_from_env()
    remote=api.request("GET",STATE+"?ref=engineering%2Fcontrol-plane-state")
    if remote.get("encoding")!="base64" or not SHA.fullmatch(remote.get("sha","")): raise ValueError("invalid state object")
    s=json.loads(base64.b64decode(remote["content"]))
    print("EXCEPTION INBOX:",json.dumps(publish(api,Inbox(token),s)))
if __name__=="__main__": main()
