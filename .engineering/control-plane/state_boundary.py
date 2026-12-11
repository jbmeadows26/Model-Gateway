"""Inactive candidate for an independently scoped state repository.

The existing product repository and workflow are unchanged. A separately
restricted state-only credential is REQUIRED; this adapter cannot prove the
credential's actual server-side scope. Never expose either token to a model.
"""
import json
import os
from urllib.request import Request,build_opener
from urllib.error import HTTPError
from ledger import GitHubStore,Conflict,STATE_URLS,BRANCH,API_BASE,authorize_request
from probe import NoRedirect

STATE_REPO="jbmeadows26/Model-Gateway-State"
STATE_BASE="https://api.github.com/repos/"+STATE_REPO
STATE_QUERY="?ref=engineering%2Fcontrol-plane-state"

class SeparatedStateStore(GitHubStore):
    """Preserve the existing ledger interface but split credential boundaries."""
    def __init__(self,product_read_token,state_only_token,*,writable=True):
        if (not isinstance(product_read_token,str) or not product_read_token.strip()
            or not isinstance(state_only_token,str) or not state_only_token.strip()
            or product_read_token.strip()==state_only_token.strip()):
            raise ValueError("distinct product read and state-only credentials required")
        super().__init__(product_read_token)
        self._state_token=state_only_token
        self._writable=writable

    def request(self,method,url,body=None):
        # Validate original operation before mapping the exact state endpoints.
        authorize_request(method,url,body)
        if method=="PUT" and url in STATE_URLS:
            return self._state_request(method,STATE_BASE+url[len(API_BASE):],body)
        if method=="GET" and url in {u+STATE_QUERY for u in STATE_URLS}:
            return self._state_request(method,STATE_BASE+url[len(API_BASE):],None)
        if method!="GET":
            raise ValueError("product repository writes denied")
        return super().request(method,url,body)

    def _state_request(self,method,url,body):
        # Revalidate even if called directly; no arbitrary state-repo API.
        allowed={STATE_BASE+u[len(API_BASE):] for u in STATE_URLS}
        if method=="PUT" and not self._writable:
            raise ValueError("read-only state credential cannot write")
        if method=="PUT" and url in allowed:
            authorize_request(method,API_BASE+url[len(STATE_BASE):],body)
        elif method=="GET" and url in {u+STATE_QUERY for u in allowed}:
            authorize_request(method,API_BASE+url[len(STATE_BASE):],body)
        else:
            raise ValueError("state repository operation denied")
        req=Request(url,method=method,headers={
            "Authorization":"Bearer "+self._state_token,
            "Accept":"application/vnd.github+json",
            "X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"},
            data=None if body is None else json.dumps(body).encode())
        try:
            with build_opener(NoRedirect()).open(req,timeout=20) as response:
                raw=response.read(1_000_001)
                if len(raw)>1_000_000:
                    raise ValueError("oversized state response")
                return json.loads(raw)
        except HTTPError as exc:
            if exc.code in (409,422):
                raise Conflict("state write rejected; reload before retry") from None
            raise RuntimeError("State GitHub HTTP "+str(exc.code)) from None


def state_store_from_env(*,writable=False,store_class=SeparatedStateStore):
    """Fail closed: no migration flag or credential means no state access.
    The flag is an activation guard, NOT independent evidence.
    """
    if os.environ.get("EG94_STATE_MIGRATION_READY")!="true":
        raise ValueError("state migration not authorized and provisioned")
    return store_class(os.environ.get("GH_TOKEN",""),os.environ.get("EG94_STATE_TOKEN",""),writable=writable)
