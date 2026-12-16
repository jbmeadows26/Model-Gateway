"""Inactive candidate for an independently scoped state repository.

The existing product repository and workflow are unchanged. A separately
restricted state-only credential is REQUIRED; this adapter cannot prove the
credential's actual server-side scope. Never expose either token to a model.
"""
import base64
import binascii
import json
import os
import threading
import time
from urllib.request import Request,build_opener
from urllib.error import HTTPError
from ledger import GitHubStore,Conflict,STATE_URLS,BRANCH,API_BASE,URL,SHA,validate,authorize_request
from probe import NoRedirect
from state_qualification import quota_snapshot,response_quota,QuotaBlocked,ADMISSION,MIN_BUFFER,blob_sha,state_bytes

STATE_REPO="jbmeadows26/Model-Gateway-State"
STATE_BASE="https://api.github.com/repos/"+STATE_REPO
STATE_QUERY="?ref=engineering%2Fcontrol-plane-state"

def decode_state_object(obj):
    """Normalize only LF/CRLF wrapping and authenticate the exact Git blob."""
    if (type(obj) is not dict or obj.get("encoding")!="base64"
        or not isinstance(obj.get("sha"),str) or not SHA.fullmatch(obj["sha"])
        or not isinstance(obj.get("content"),str)):
        raise ValueError("invalid state object")
    encoded=obj["content"].replace("\r\n","\n").replace("\n","")
    try:raw=base64.b64decode(encoded,validate=True)
    except (binascii.Error,ValueError):
        raise ValueError("malformed state Base64") from None
    if base64.b64encode(raw).decode("ascii")!=encoded:
        raise ValueError("noncanonical state Base64")
    if blob_sha(raw)!=obj["sha"]:
        raise ValueError("state blob digest mismatch")
    return obj["sha"],raw

class StateConflict(Conflict):
    def __init__(self,status):
        super().__init__("state CAS rejected; reload before retry")
        self.status=status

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
        self._quota_lock=threading.Lock()
        self._remaining={}
        self._blocked=False

    def _verified_object(self):
        sha,raw=decode_state_object(self.request("GET",URL+STATE_QUERY))
        state=json.loads(raw);validate(state)
        return state,sha,raw

    def load(self):
        try:
            state,sha,_=self._verified_object()
            return state,sha
        except Exception:
            self._blocked=True
            raise

    def save(self,previous,sha,updated):
        if not self._writable or self._blocked:
            raise ValueError("state writer unavailable")
        validate(previous);raw=state_bytes(updated)
        if not isinstance(sha,str) or not SHA.fullmatch(sha) or updated["revision"]!=previous["revision"]+1:
            raise ValueError("invalid state revision")
        expected=blob_sha(raw)
        body={"branch":BRANCH,"sha":sha,"message":"EG94: assignment ledger revision "+str(updated["revision"]),
              "content":base64.b64encode(raw).decode("ascii")}
        # Only a server-confirmed CAS conflict may be retried by the caller.
        # A success with unverified response/read-back is ambiguous: audit,
        # never submit a second PUT.
        try:result=self.request("PUT",URL,body)
        except StateConflict:raise
        except Exception:
            self._blocked=True
            raise
        try:
            if type(result) is not dict or type(result.get("content")) is not dict or result["content"].get("sha")!=expected:
                raise ValueError("state write digest mismatch; audit")
            for attempt in range(4):
                state,actual,data=self._verified_object()
                if (actual,data)==(expected,raw):return
                if actual!=sha or state!=previous:
                    raise ValueError("unexpected state after write; audit")
                if attempt==3:raise ValueError("state read-back incomplete; audit")
                time.sleep(attempt+1)
        except Exception:
            self._blocked=True
            raise

    def request(self,method,url,body=None):
        # Validate original operation before mapping the exact state endpoints.
        authorize_request(method,url,body)
        if method=="PUT" and url in STATE_URLS:
            return self._state_request(method,STATE_BASE+url[len(API_BASE):],body)
        if method=="GET" and url in {u+STATE_QUERY for u in STATE_URLS}:
            return self._state_request(method,STATE_BASE+url[len(API_BASE):],None)
        if method!="GET":
            raise ValueError("product repository writes denied")
        return self._product_request(method,url,body)

    def _product_request(self,method,url,body):
        authorize_request(method,url,body)
        if method!="GET":raise ValueError("product repository writes denied")
        return self._execute(self.token,"product",method,url,body)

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
        return self._execute(self._state_token,"writer" if self._writable else "reader",method,url,body)

    def _authorize_transport(self,token,role,method,url,body):
        # Revalidate the final network target, including direct calls to the
        # transport helper. No caller-provided URL or role overrides.
        if role=="product" and token==self.token and method=="GET":
            authorize_request(method,url,body)
            if url in {u+STATE_QUERY for u in STATE_URLS}:
                raise ValueError("product state reads denied by separated transport")
            return
        if token!=self._state_token or role!=("writer" if self._writable else "reader"):
            raise ValueError("state transport identity mismatch")
        allowed={STATE_BASE+u[len(API_BASE):] for u in STATE_URLS}
        if method=="PUT" and self._writable and url in allowed:
            authorize_request(method,API_BASE+url[len(STATE_BASE):],body)
        elif method=="GET" and url in {u+STATE_QUERY for u in allowed}:
            authorize_request(method,API_BASE+url[len(STATE_BASE):],body)
        else:raise ValueError("state transport target denied")

    def _execute(self,token,role,method,url,body):
        self._authorize_transport(token,role,method,url,body)
        # Serialize this invocation's admission and request, not other
        # workflows sharing GitHub's quota. No automatic retries or reset wait.
        with self._quota_lock:
            if self._blocked:raise QuotaBlocked("state transport circuit open")
            try:
                if role not in self._remaining or method=="PUT":
                    core=quota_snapshot(token,role)
                    remaining=core["remaining"]
                    if remaining<ADMISSION:raise QuotaBlocked("state credential below admission threshold")
                    self._remaining[role]=min(self._remaining.get(role,remaining),remaining)
                if self._remaining[role]<=MIN_BUFFER or (method=="PUT" and self._remaining[role]<ADMISSION):
                    raise QuotaBlocked("state transport protected headroom exhausted")
                self._remaining[role]-=1
                return self._http(token,role,method,url,body)
            except StateConflict:raise
            except Exception:
                self._blocked=True
                raise

    def _http(self,token,role,method,url,body):
        req=Request(url,method=method,headers={
            "Authorization":"Bearer "+token,
            "Accept":"application/vnd.github+json",
            "X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json","Cache-Control":"no-cache"},
            data=None if body is None else json.dumps(body).encode())
        try:
            with build_opener(NoRedirect()).open(req,timeout=20) as response:
                raw=response.read(1_000_001)
                if len(raw)>1_000_000:
                    raise ValueError("oversized state response")
                remaining=response_quota(response.status,response.headers)
                self._remaining[role]=min(self._remaining[role],remaining)
                return json.loads(raw)
        except HTTPError as exc:
            try:raw=exc.read(8193) if exc.fp is not None else b""
            finally:exc.close()
            if len(raw)>8192:raise ValueError("oversized state error; no authorization evidence") from None
            remaining=response_quota(exc.code,exc.headers,raw)
            self._remaining[role]=min(self._remaining[role],remaining)
            if method=="PUT" and exc.code in (409,422):
                raise StateConflict(exc.code) from None
            raise RuntimeError("State GitHub HTTP "+str(exc.code)) from None


def state_store_from_env(*,writable=False,store_class=SeparatedStateStore):
    """Fail closed: no migration flag or credential means no state access.
    The flag is an activation guard, NOT independent evidence.
    """
    if os.environ.get("EG94_STATE_MIGRATION_READY")!="true":
        raise ValueError("state migration not authorized and provisioned")
    return store_class(os.environ.get("GH_TOKEN",""),os.environ.get("EG94_STATE_TOKEN",""),writable=writable)
