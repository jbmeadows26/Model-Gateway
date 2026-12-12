"""Persist worst-case request reservations before credentials reach a pilot.
UTC accounting; no refunds or automatic retry after conflicts.
Only this control plane is covered, not other OpenRouter clients.
"""
import base64
import copy
from datetime import datetime, timezone
import json
import os
import re
import sys
from ledger import GitHubStore, BRANCH, URL, SHA

LIMIT=12
BUDGET_URL=URL.replace("control-plane-state.json","control-plane-budget.json")
MODES={"[eg94-probe]":1,"[eg94-pilot]":6,"[eg94-new-defect]":6}

def reserve(s, day, run, head, count):
    if (s.get("schema")!=1 or type(s.get("revision")) is not int or s["revision"]<0
        or not isinstance(s.get("reservations"),list) or not isinstance(s.get("day"),str)
        or not re.fullmatch(r"\d{4}-\d{2}-\d{2}",day)
        or (s["day"] and day<s["day"]) or not re.fullmatch(r"\d+:\d+",run)
        or not SHA.fullmatch(head) or type(count) is not int or count not in (1,6)):
        raise ValueError("invalid budget state or request")
    seen=set()
    for r in s["reservations"]:
        if (not isinstance(r,dict) or not re.fullmatch(r"\d+:\d+",r.get("run",""))
            or r["run"] in seen or not SHA.fullmatch(r.get("head",""))
            or type(r.get("count")) is not int or r["count"] not in (1,6)):
            raise ValueError("invalid reservation history")
        seen.add(r["run"])
    out=copy.deepcopy(s)
    if day!=s["day"]:
        out["day"]=day
        out["reservations"]=[]
    if any(r["run"]==run for r in out["reservations"]):
        raise ValueError("duplicate run reservation")
    if sum(r["count"] for r in out["reservations"])+count>LIMIT:
        raise ValueError("daily inference reservation exhausted")
    out["reservations"].append({"run":run,"head":head,"count":count})
    out["revision"]+=1
    return out

def main():
    event=json.load(open(os.environ["GITHUB_EVENT_PATH"]))
    message=event["head_commit"]["message"]
    modes=[m for m in MODES if m in message]
    if len(modes)!=1 or os.environ.get("GITHUB_EVENT_NAME")!="push" or os.environ.get("GITHUB_REF")!="refs/heads/engineering/control-plane":
        raise SystemExit("exactly one authorized qualification mode required")
    from state_boundary import state_store_from_env
    api=state_store_from_env(writable=sys.argv[1:]!=["verify"])
    r=api.request("GET",BUDGET_URL+"?ref=engineering%2Fcontrol-plane-state")
    if r.get("encoding")!="base64" or not SHA.fullmatch(r.get("sha","")):
        raise ValueError("invalid remote budget file")
    s=json.loads(base64.b64decode(r["content"]))
    day=datetime.now(timezone.utc).date().isoformat()
    run=os.environ["GITHUB_RUN_ID"]+":"+os.environ["GITHUB_RUN_ATTEMPT"]
    if sys.argv[1:] == ["verify"]:
        matches=[x for x in s.get("reservations",[]) if x.get("run")==run]
        if s.get("day")!=day or len(matches)!=1 or matches[0]!={"run":run,"head":os.environ["GITHUB_SHA"],"count":MODES[modes[0]]}:
            raise ValueError("current run attempt lacks a valid reservation")
        if sum(x["count"] for x in s["reservations"])>LIMIT:
            raise ValueError("daily reservation limit exceeded")
        with open(os.environ["GITHUB_ENV"],"a") as out:
            out.write("EG94_BUDGET_DAY="+day+"\n")
        print("Current run/attempt reservation verified; no extra requests allocated")
        return
    if sys.argv[1:]:
        raise ValueError("invalid budget command")
    out=reserve(s,day,run,os.environ["GITHUB_SHA"],MODES[modes[0]])
    api.request("PUT",BUDGET_URL,{"branch":BRANCH,"sha":r["sha"],
        "message":"EG94: reserve bounded inference capacity",
        "content":base64.b64encode((json.dumps(out,indent=2)+"\n").encode()).decode()})
    print("RESERVED:",json.dumps({"day":day,"run":run,"count":MODES[modes[0]],"daily_limit":LIMIT,"mode":modes[0]}))

if __name__=="__main__":
    main()
