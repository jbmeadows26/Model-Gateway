"""Verify environment protection before any hosted inference reservation or call."""
import os
import sys
from ledger import GitHubStore, REPO

BASE="https://api.github.com/repos/"+REPO+"/environments/engineering-automation"

def verify_environment(api):
    p=api.request("GET",BASE)
    if p.get("name")!="engineering-automation":
        raise ValueError("wrong environment")
    cfg=p.get("deployment_branch_policy") or {}
    if cfg.get("custom_branch_policies") is not True or cfg.get("protected_branches") is not False:
        raise ValueError("exclusive branch policy not established")
    if p.get("can_admins_bypass") is not False:
        raise ValueError("administrator bypass prevention not established")
    r=api.request("GET",BASE+"/deployment-branch-policies?per_page=100")
    rows=r.get("branch_policies")
    if r.get("total_count")!=1 or not isinstance(rows,list) or len(rows)!=1 or rows[0].get("name")!="engineering/control-plane" or rows[0].get("type")!="branch":
        raise ValueError("exclusive engineering branch rule not established")
    return True

def main():
    if sys.argv[1:] or os.environ.get("GITHUB_REF")!="refs/heads/engineering/control-plane" or os.environ.get("GITHUB_EVENT_NAME")!="push":
        raise SystemExit("invalid environment gate invocation")
    verify_environment(GitHubStore(os.environ["GH_TOKEN"]))
    print("ENVIRONMENT GATE PASS: exact branch and admin bypass disabled")

if __name__=="__main__":
    main()
