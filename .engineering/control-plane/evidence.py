"""Read GitHub's own run, job and PR review records; fail closed."""
import json
import os
import re
import sys
from ledger import GitHubStore, REPO, SHA

BASE = "https://api.github.com/repos/" + REPO
WORKFLOW = ".github/workflows/eg94-control-plane.yml"
BRANCH = "engineering/control-plane"

def run_evidence(api, run_id, head, required, attempt=1):
    if (type(run_id) is not int or run_id <= 0 or not isinstance(head,str) or not SHA.fullmatch(head)
            or type(attempt) is not int or attempt < 1 or not required or len(set(required))!=len(required)):
        raise ValueError("invalid evidence reference")
    r = api.request("GET",BASE+"/actions/runs/"+str(run_id))
    if (r.get("id") != run_id or r.get("head_sha") != head
            or r.get("head_branch") != BRANCH or r.get("event") != "push"
            or r.get("path","").split("@")[0] != WORKFLOW
            or r.get("status") != "completed" or r.get("conclusion") != "success"
            or r.get("repository",{}).get("full_name") != REPO
            or r.get("head_repository",{}).get("full_name") != REPO
            or r.get("run_attempt") != attempt):
        raise ValueError("run identity or result mismatch")
    j = api.request("GET",BASE+"/actions/runs/"+str(run_id)+"/jobs?filter=latest&per_page=100")
    jobs = j.get("jobs",[])
    if not isinstance(jobs,list) or not jobs or j.get("total_count") != len(jobs) or len(jobs)>100:
        raise ValueError("incomplete job coverage")
    if any(type(x.get("id")) is not int or x["id"]<1 or x.get("run_id")!=run_id
           or x.get("run_attempt")!=attempt or x.get("head_sha")!=head for x in jobs):
        raise ValueError("job identity mismatch")
    if len({x["id"] for x in jobs})!=len(jobs):
        raise ValueError("duplicate job identity")
    for name in required:
        matches = [x for x in jobs if x.get("name")==name]
        if len(matches)!=1 or matches[0].get("conclusion")!="success" or matches[0].get("status")!="completed" or matches[0].get("head_sha")!=head:
            raise ValueError("required job not successful: "+name)
    return {"run_id":run_id,"head":head,"attempt":attempt,"required_jobs":list(required)}

def independent_review(api, pr, head, owner):
    if type(pr) is not int or pr != 95 or not SHA.fullmatch(head) or not owner.strip():
        raise ValueError("invalid review reference")
    p = api.request("GET",BASE+"/pulls/"+str(pr))
    if p.get("head",{}).get("sha") != head or p.get("head",{}).get("ref") != BRANCH or p.get("state") != "open":
        raise ValueError("PR head is stale")
    excluded = {owner.strip().lower(),p.get("user",{}).get("login","").lower()}
    reviews = api.request("GET",BASE+"/pulls/"+str(pr)+"/reviews?per_page=100")
    if not isinstance(reviews,list) or len(reviews)>=100:
        raise ValueError("review coverage incomplete")
    latest={}
    for r in sorted(reviews,key=lambda r:r.get("id",0)):
        login=r.get("user",{}).get("login","").lower()
        if login and r.get("state") in ("APPROVED","CHANGES_REQUESTED","DISMISSED"):
            latest[login]=r
    if any(r.get("state")=="CHANGES_REQUESTED" for r in latest.values()):
        raise ValueError("unresolved requested changes")
    for login,r in latest.items():
        if (login not in excluded and r.get("state")=="APPROVED"
                and r.get("commit_id")==head and r.get("author_association") in ("OWNER","MEMBER","COLLABORATOR")
                and r.get("user",{}).get("type")=="User"):
            return {"review_id":r["id"],"reviewer":login,"head":head}
    raise ValueError("no independent authorized approval for exact head")

def main():
    api=GitHubStore(os.environ.get("GH_TOKEN",""))
    # Historical proof of live coding, not clearance of current PR.
    h="f88294433cf8d6d30a2c2967bd4c2c33aaebb61d"
    print("HISTORICAL CI:",json.dumps(run_evidence(api,48222575011,h,("unit","coding-pilot"))))
    # Must stay blocked if the current exact head lacks independent review.
    head=os.environ["GITHUB_SHA"]
    try:
        review=independent_review(api,95,head,"jbmeadows26")
    except ValueError as exc:
        print("REVIEW GATE BLOCKED:",str(exc))
    else:
        print("REVIEW RECORD:",json.dumps(review))
    print("No ledger verification or merge performed")

if __name__=="__main__":
    main()
