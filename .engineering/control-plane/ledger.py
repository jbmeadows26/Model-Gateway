"""Persisted assignment ledger; compare-and-swap via GitHub Contents API.
No agent access to token. Remote writes are explicit administrative operations,
not enabled in the qualification workflow.
"""
import base64
import copy
import json
import os
import re
import secrets
import sys
import time
from urllib.request import Request, build_opener
from urllib.error import HTTPError
from probe import NoRedirect

REPO = "jbmeadows26/Model-Gateway"
BRANCH = "engineering/control-plane-state"
PATH = ".engineering/control-plane-state.json"
URL = "https://api.github.com/repos/" + REPO + "/contents/" + PATH
SHA = re.compile(r"[0-9a-f]{40}")
MAX_ATTEMPTS = 2
LEASE_SECONDS = 900

class Conflict(RuntimeError):
    pass

def validate(s):
    if not isinstance(s,dict) or "lease" not in s:
        raise ValueError("missing lease field")
    if s.get("schema") != 1 or type(s.get("revision")) is not int or s["revision"] < 0:
        raise ValueError("invalid ledger schema")
    if not isinstance(s.get("tasks"), list) or len(s["tasks"]) > 100:
        raise ValueError("invalid task list")
    by_id = {}
    for t in s["tasks"]:
        if (not isinstance(t,dict) or not isinstance(t.get("id"), str) or not t["id"] or t["id"] in by_id
                or type(t.get("priority")) is not int
                or type(t.get("attempts")) is not int or not 0 <= t["attempts"] <= MAX_ATTEMPTS
                or t.get("state") not in {"ready","running","audit","verified"}
                or not isinstance(t.get("dependencies"),list)):
            raise ValueError("invalid task")
        by_id[t["id"]] = t
    for t in by_id.values():
        if any(not isinstance(d,str) or d not in by_id or d == t["id"] for d in t["dependencies"]) or len(set(t["dependencies"])) != len(t["dependencies"]):
            raise ValueError("invalid dependency")
    # Reject multi-node dependency cycles before they can silently deadlock the queue.
    visiting,done=set(),set()
    def visit(key):
        if key in visiting:
            raise ValueError("cyclic task dependencies")
        if key in done:
            return
        visiting.add(key)
        for dependency in by_id[key]["dependencies"]:
            visit(dependency)
        visiting.remove(key)
        done.add(key)
    for key in by_id:
        visit(key)
    running = [t["id"] for t in by_id.values() if t["state"] == "running"]
    lease = s.get("lease")
    if lease is None:
        if running:
            raise ValueError("running without lease")
    elif (not isinstance(lease,dict) or running != [lease.get("task")]
          or not isinstance(lease.get("owner"),str) or not lease["owner"].strip()
          or not isinstance(lease.get("nonce"),str) or not lease["nonce"]
          or not isinstance(lease.get("head"),str) or not SHA.fullmatch(lease["head"])
          or type(lease.get("expires")) is not int):
        raise ValueError("invalid lease")
    return by_id

def plan(s, now):
    by_id = validate(s)
    lease = s["lease"]
    if lease:
        return {"action":"audit_expired" if now >= lease["expires"] else "busy",
                "task":lease["task"]}
    ready = [t for t in by_id.values() if t["state"] == "ready" and t["attempts"] < MAX_ATTEMPTS
             and all(by_id[d]["state"] == "verified" for d in t["dependencies"])]
    if not ready:
        return {"action":"idle_or_blocked"}
    return {"action":"claimable","task":min(ready,key=lambda t:(t["priority"],t["id"]))["id"]}

def claim(s, owner, head, now):
    p = plan(s, now)
    if p["action"] != "claimable" or not owner.strip() or not SHA.fullmatch(head):
        raise ValueError("claim blocked")
    out = copy.deepcopy(s)
    by_id = validate(out)
    t = by_id[p["task"]]
    t["state"] = "running"
    t["attempts"] += 1
    out["lease"] = {"task":t["id"],"owner":owner,"head":head,
                    "nonce":secrets.token_hex(16),"expires":now+LEASE_SECONDS}
    out["revision"] += 1
    validate(out)
    return out

def fail(s, owner, nonce, head, now):
    validate(s)
    lease = s["lease"]
    if not lease or (owner,nonce,head) != (lease["owner"],lease["nonce"],lease["head"]):
        raise ValueError("stale lease")
    out = copy.deepcopy(s)
    t = validate(out)[lease["task"]]
    t["state"] = "audit" if now >= lease["expires"] or t["attempts"] >= MAX_ATTEMPTS else "ready"
    out["lease"] = None
    out["revision"] += 1
    validate(out)
    return out

def expire(s, now):
    validate(s)
    l = s["lease"]
    if not l or now < l["expires"]:
        raise ValueError("lease not expired")
    return fail(s,l["owner"],l["nonce"],l["head"],now)

STATE_URLS = frozenset(URL.replace("control-plane-state.json",name) for name in (
    "control-plane-state.json","control-plane-budget.json",
    "control-plane-pilot-disposition.json","control-plane-lock-test.json"))
API_BASE = "https://api.github.com/repos/" + REPO

def authorize_request(method,url,body):
    """Scope the trusted client, not the underlying GitHub token permission."""
    if method == "PUT":
        if (url not in STATE_URLS or not isinstance(body,dict)
            or set(body)!={"branch","sha","message","content"}
            or body["branch"]!=BRANCH or not isinstance(body["sha"],str)
            or not SHA.fullmatch(body["sha"])
            or not isinstance(body["message"],str) or not body["message"].startswith("EG94:")
            or not isinstance(body["content"],str) or len(body["content"])>1_000_000):
            raise ValueError("state write outside permitted scope")
        return
    if method != "GET" or body is not None:
        raise ValueError("GitHub method denied")
    if url in {u+"?ref=engineering%2Fcontrol-plane-state" for u in STATE_URLS}:
        return
    if not url.startswith(API_BASE+"/"):
        raise ValueError("GitHub URL outside permitted repository")
    path=url[len(API_BASE):]
    if (re.fullmatch(r"/actions/runs/[0-9]+(?:/jobs\?filter=latest&per_page=100)?",path)
        or re.fullmatch(r"/pulls/[0-9]+(?:/reviews\?per_page=100)?",path)
        or re.fullmatch(r"/contents/\.engineering/control-plane/ledger\.py\?ref=[0-9a-f]{40}",path)
        or path in {"/environments/engineering-automation",
                    "/environments/engineering-automation/deployment-branch-policies?per_page=100"}):
        return
    raise ValueError("GitHub read outside permitted scope")

class GitHubStore:
    def __init__(self, token):
        if not token:
            raise ValueError("missing GitHub token")
        self.token = token
    def request(self, method, url, body=None):
        authorize_request(method,url,body)
        req = Request(url,method=method,headers={
            "Authorization":"Bearer "+self.token,"Accept":"application/vnd.github+json",
            "X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"},
            data=None if body is None else json.dumps(body).encode())
        try:
            with build_opener(NoRedirect()).open(req,timeout=20) as r:
                data = r.read(1_000_001)
                if len(data)>1_000_000:
                    raise ValueError("oversized ledger")
                return json.loads(data)
        except HTTPError as exc:
            if exc.code in (409,422):
                raise Conflict("ledger write rejected; reload before retry") from None
            if method=="GET" and exc.code in (403,429) and exc.headers and exc.headers.get("X-RateLimit-Remaining")=="0":
                reset=exc.headers.get("X-RateLimit-Reset","")
                print("LEDGER CORE QUOTA EXHAUSTED:",json.dumps({"status":exc.code,
                    "reset":int(reset) if reset.isdecimal() else None,"stateWrites":0}),flush=True)
            raise RuntimeError("GitHub HTTP "+str(exc.code)) from None
    def load(self):
        r = self.request("GET",URL+"?ref=engineering%2Fcontrol-plane-state")
        if r.get("encoding") != "base64" or not SHA.fullmatch(r.get("sha","")):
            raise ValueError("invalid ledger object")
        s = json.loads(base64.b64decode(r["content"]))
        validate(s)
        return s,r["sha"]
    def save(self, previous, sha, updated):
        validate(previous)
        validate(updated)
        if not SHA.fullmatch(sha) or updated["revision"] != previous["revision"]+1:
            raise ValueError("invalid revision")
        # Contents API checks the supplied blob SHA, including concurrent updates.
        self.request("PUT",URL,{"branch":BRANCH,"sha":sha,
            "message":"EG94: assignment ledger revision "+str(updated["revision"]),
            "content":base64.b64encode((json.dumps(updated,sort_keys=True,indent=2)+"\n").encode()).decode()})

def main():
    # Deliberately only read-only planning; no CLI write or mark-verified operation.
    if sys.argv[1:] == ["plan-migrated"]:
        from state_boundary import state_store_from_env
        s,sha = state_store_from_env().load()
    elif sys.argv[1:] == ["plan"]:
        if os.environ.get("EG94_STATE_MIGRATION_READY")=="true":
            raise ValueError("legacy planner forbidden after migration activation")
        s,sha = GitHubStore(os.environ.get("GH_TOKEN","")).load()
    else:
        raise SystemExit("only read-only planning is enabled")
    print(json.dumps({"ledger_blob":sha,"revision":s["revision"],"decision":plan(s,int(time.time()))}))

if __name__ == "__main__":
    main()
