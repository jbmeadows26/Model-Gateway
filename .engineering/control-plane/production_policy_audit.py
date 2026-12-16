"""Read-only production environment metadata audit using product workflow token.
No production secret references, token introspection, state access or writes.
"""
import json
import os
from urllib.error import HTTPError
from urllib.request import Request,build_opener
from state_qualification import quota_snapshot,response_quota,verify_current_candidate,request,QuotaBlocked
from probe import NoRedirect

BASE="https://api.github.com/repos/jbmeadows26/Model-Gateway"
NAMES=("engineering-state","engineering-state-read","engineering-automation")
VARIABLES=("EG94_STATE_MIGRATION_READY","EG94_HOSTED_INFERENCE_APPROVED",
           "EG94_HISTORICAL_CACHE_APPROVED","EG94_HISTORICAL_PUBLICATION_APPROVED")

def read(token,path):
    allowed={"/environments/"+name+suffix for name in NAMES for suffix in ("","/deployment-branch-policies?per_page=100")}
    allowed.update(("/branches/main","/branches/engineering%2Fcontrol-plane"))
    if path not in allowed:raise ValueError("policy audit endpoint denied")
    req=Request(BASE+path,method="GET",headers={"Authorization":"Bearer "+token,
        "Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","Cache-Control":"no-cache"})
    try:
        with build_opener(NoRedirect()).open(req,timeout=20) as r:
            raw=r.read(1000001)
            if len(raw)>1000000:raise ValueError("oversized audit response")
            response_quota(r.status,r.headers)
            return json.loads(raw)
    except HTTPError as e:
        try:raw=e.read(8193)
        finally:e.close()
        response_quota(e.code,e.headers,raw)
        if e.code in (403,404):
            print("PRODUCTION POLICY UNAVAILABLE:",json.dumps({"path":path,"status":e.code}),flush=True)
            return None
        raise RuntimeError("policy audit HTTP "+str(e.code)) from None

def main():
    if (os.environ.get("GITHUB_REPOSITORY")!="jbmeadows26/Model-Gateway"
        or os.environ.get("GITHUB_REF")!="refs/heads/engineering/control-plane"
        or os.environ.get("GITHUB_EVENT_NAME")!="push"):
        raise ValueError("production policy audit scope denied")
    values={k:(os.environ.get(k) if os.environ.get(k) in ("true","false") else "unset-or-other") for k in VARIABLES}
    print("PRODUCTION WORKFLOW VARIABLES:",json.dumps(values,sort_keys=True),flush=True)
    if any(values[k]!="false" for k in VARIABLES[:2]):
        raise ValueError("activation flags not explicitly false")
    token=os.environ["GH_TOKEN"];quota_snapshot(token,"product")
    verify_current_candidate(request,token,os.environ["GITHUB_SHA"])
    for name in NAMES:
        path="/environments/"+name
        env=read(token,path)
        if env is None:continue
        branch=read(token,path+"/deployment-branch-policies?per_page=100")
        policies=env.get("deployment_branch_policy") or {}
        rules=branch.get("branch_policies",[]) if isinstance(branch,dict) else []
        result={"name":name,"nameMatches":env.get("name")==name,
            "adminBypass":env.get("can_admins_bypass"),
            "customBranchPolicies":policies.get("custom_branch_policies"),
            "protectedBranches":policies.get("protected_branches"),
            "branchRules":[{"name":r.get("name"),"type":r.get("type")} for r in rules],
            "branchRulesComplete":isinstance(branch,dict) and branch.get("total_count")==len(rules),
            "protectionRuleTypes":[r.get("type") for r in env.get("protection_rules",[])],
            "credentialScopeVerified":False}
        print("PRODUCTION ENVIRONMENT POLICY:",json.dumps(result,sort_keys=True),flush=True)
    for path in ("/branches/main","/branches/engineering%2Fcontrol-plane"):
        obj=read(token,path)
        if obj is not None:
            print("PRODUCTION BRANCH METADATA:",json.dumps({"name":obj.get("name"),"protected":obj.get("protected")},sort_keys=True),flush=True)
    quota_snapshot(token,"product")
    print("PRODUCTION POLICY AUDIT: metadata only; actual credential scopes and independent acceptance not established",flush=True)
if __name__=="__main__":main()
