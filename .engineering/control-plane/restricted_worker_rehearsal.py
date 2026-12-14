"""Protected live rehearsal; fixed separate state-only lock fixture.
No actual model execution, production flag changes, or original fixture writes.
"""
import base64
import binascii
import copy
import json
import os
import time
from urllib.parse import quote
import ledger
import state_boundary as b
import state_qualification as q
import stage4_assignment as a

BRANCH="qualification/worker-rollback-20261214"
PIN="e4247d1a4cd0ae3a4d8dcfe25dde4d50bc8ee35c"
URL=b.STATE_BASE+q.LOCK
READ=URL+"?ref="+quote(BRANCH,safe="")

def decode_object(obj):
    """Accept only GitHub line wrapping; authenticate exact decoded bytes."""
    if (type(obj) is not dict or obj.get("encoding")!="base64"
        or not isinstance(obj.get("sha"),str) or not ledger.SHA.fullmatch(obj["sha"])
        or not isinstance(obj.get("content"),str)):
        raise ValueError("invalid fixture object")
    # GitHub Contents API wraps Base64 with LF (and potentially CRLF).
    # Do not discard spaces, tabs, other characters or malformed padding.
    encoded=obj["content"].replace("\r\n","\n").replace("\n","")
    try:raw=base64.b64decode(encoded,validate=True)
    except (binascii.Error,ValueError):
        raise ValueError("malformed fixture Base64") from None
    if base64.b64encode(raw).decode("ascii")!=encoded:
        raise ValueError("noncanonical fixture Base64")
    if q.blob_sha(raw)!=obj["sha"]:
        raise ValueError("fixture digest mismatch")
    return obj["sha"],raw

class RehearsalReader(b.SeparatedStateStore):
    def _authorize_transport(self,token,role,method,url,body):
        if token!=self._state_token or role!="reader" or self._writable or method!="GET" or url!=READ or body is not None:
            raise ValueError("rehearsal reader target denied")

class RehearsalStore(b.SeparatedStateStore):
    """Use the actual metered production HTTP transport, only on this fixture."""
    def __init__(self,product,reader,writer):
        super().__init__(product,writer,writable=True)
        self.reader=RehearsalReader(product,reader,writable=False)
        self.closed=False
    def _authorize_transport(self,token,role,method,url,body):
        if self.closed or token!=self._state_token or role!="writer" or not self._writable:
            raise ValueError("rehearsal writer suspended or identity mismatch")
        if method=="GET" and url==READ and body is None:return
        if (method!="PUT" or url!=URL or type(body) is not dict or set(body)!={"branch","sha","message","content"}
            or body["branch"]!=BRANCH or body["message"]!="EG94 qualification: disposable credential test"
            or not isinstance(body["sha"],str) or not ledger.SHA.fullmatch(body["sha"])
            or not isinstance(body["content"],str) or len(body["content"])>100000):
            raise ValueError("rehearsal writer target denied")
    def request(self,*args,**kwargs):
        raise ValueError("canonical production paths disabled in rehearsal")
    def load(self):
        if self.closed:raise ValueError("worker suspended")
        result=self.reader._execute(self.reader._state_token,"reader","GET",READ,None)
        sha,raw=decode_object(result)
        state=json.loads(raw);ledger.validate(state);return state,sha
    def save(self,previous,sha,updated):
        if self.closed:raise ValueError("worker suspended")
        ledger.validate(previous);raw=q.state_bytes(updated)
        if updated["revision"]!=previous["revision"]+1:raise ValueError("fixture revision mismatch")
        expect=q.blob_sha(raw)
        result=self._execute(self._state_token,"writer","PUT",URL,q.payload(BRANCH,sha,raw))
        if result.get("content",{}).get("sha")!=expect:raise ValueError("fixture write digest mismatch; audit")
        for store,role,token in ((self,"writer",self._state_token),(self.reader,"reader",self.reader._state_token)):
            for attempt in range(4):
                observed=store._execute(token,role,"GET",READ,None)
                actual_sha,data=decode_object(observed)
                if (actual_sha,data)==(expect,raw):break
                if actual_sha!=sha or json.loads(data)!=previous:
                    raise ValueError("unexpected fixture state; audit")
                if attempt==3:raise ValueError("fixture read-back incomplete; audit")
                time.sleep(attempt+1)
    def suspend(self):self.closed=True

def require(value,message):
    if not value:raise ValueError(message)

def main():
    head,tokens=q.guard(os.environ);product,reader,writer=tokens
    with open(os.environ["GITHUB_EVENT_PATH"]) as f:q.verify_trigger(json.load(f),head)
    q.admitted(q.quota_snapshot,product,"product")
    q.verify_current_candidate(q.request,product,head);q.check_environment(q.request,product)
    for role,token in (("reader",reader),("writer",writer)):q.admitted(q.quota_snapshot,token,role)
    before={n:q.object_at(q.request,product,q.PRODUCT,n,q.LEGACY) for n in q.NAMES}
    require(all(q.object_at(q.request,reader,q.STATE,n,q.LEGACY)==v for n,v in before.items()),"legacy state copy differs")
    protected=q.object_at(q.request,reader,q.STATE,q.NAMES[-1],q.DISPOSABLE)
    require(protected[0]==PIN and json.loads(protected[1])["revision"]==15,"original disposable fixture changed")
    make=lambda:RehearsalStore(product,reader,writer)
    worker=make();initial,sha=worker.load()
    require(sha==PIN and initial["lease"] is None and "historicalReceiptCacheV1" not in initial,"new fixture not exact clean baseline")
    # Authenticate the optional cache input before the first fixture write.
    # A low quota or denied historical budget never strands a reserved lease.
    from github_supervisor import API,QuotaDeferred,HistoricalReceiptCache,repository_receipt
    cache_status="DEFERRED";run=None;receipt=None;api=None
    try:
        api=API(product,budgeted=True);api.category="historical"
        run=api.call("GET","/actions/runs/48519518914/attempts/1")
        receipt=repository_receipt(api,run)
        require(receipt["head"]=="6ae3c26476d8ca9d9c7e11631198ca000b3f73c5" and receipt["failed_jobs"]==[149058449533],"historical receipt identity mismatch")
    except QuotaDeferred:run=None;receipt=None
    if api is not None:print("REHEARSAL CACHE API:",json.dumps(api.telemetry(),sort_keys=True),flush=True)
    now=int(time.time())
    assignment={"role":"qa","task":"isolated-restart-fixture-"+head[:12],"sourceHead":head,"checkoutHead":head,
        "sourceBranch":q.QUALIFICATION_BRANCH,"workflow":".github/workflows/eg94-control-plane.yml","jobName":"restricted-worker-rehearsal",
        "steps":["fixture reservation only"],"contractSha256":a.digest(b"no model execution; rehearsal fixture")}
    identity={"run":int(os.environ["GITHUB_RUN_ID"]),"job":900000000000001,"head":head,"attempt":1}
    challenge=a.digest(b"rehearsal challenge"+head.encode());nonce=a.digest(b"rehearsal nonce"+head.encode())
    def reserve(state,expected=identity):return a.reserve(state,assignment,expected,challenge,"fixture-worker",now,nonce)
    key=a.assignment(assignment)
    pending=reserve(initial);require(pending is not None,"fixture already exists")
    worker.save(initial,sha,pending)
    worker.suspend()
    # A stopped worker cannot write even with otherwise valid fixture state.
    try:worker.save(initial,sha,pending)
    except ValueError:pass
    else:raise ValueError("suspended worker wrote")
    restart=make();state,blob=restart.load()
    require(state==pending and reserve(state) is None,"restart did not suppress duplicate reservation")
    try:reserve(state,dict(identity,run=identity["run"]+1))
    except ValueError:pass
    else:raise ValueError("cross-run duplicate accepted")
    # Advance only the logical test clock, no waiting or actual task execution.
    recovered=a.expire_assignment(state,key,now+901)
    restart.save(state,blob,recovered);restart.suspend()
    again=make();state,blob=again.load()
    require(state==recovered and reserve(state) is None and a.entries(state)[key]["lease"] is None,"recovered assignment reopened")
    # Actual cache adapter uses a fresh reader/worker transport; only a real
    # authenticated historical receipt is admitted, and only above 90% quota.
    if run is not None and receipt is not None:
        cache=HistoricalReceiptCache(again);require(cache.lookup(run) is None,"fixture cache not empty")
        cache.remember(run,receipt);require(cache.flush(),"authenticated cache write missing")
        again.suspend();again=make();cache=HistoricalReceiptCache(again)
        require(cache.lookup(run)==receipt,"authenticated cache not recovered after restart")
        cache.remember(run,receipt);require(not cache.flush(),"duplicate cache write")
        cache_status="PASS"
    state,blob=again.load()
    clean=copy.deepcopy(state)
    del clean["stage4Assignments"][key]
    if "stage4Assignments" not in initial:del clean["stage4Assignments"]
    clean.pop("historicalReceiptCacheV1",None);clean["revision"]+=1
    target=copy.deepcopy(initial);target["revision"]=clean["revision"]
    require(clean==target,"cleanup would change unrelated state")
    again.save(state,blob,clean);again.suspend()
    final,_=make().load();require(final==target,"rehearsal cleanup incomplete")
    require(q.object_at(q.request,reader,q.STATE,q.NAMES[-1],q.DISPOSABLE)==protected,"original fixture changed")
    require(all(q.object_at(q.request,product,q.PRODUCT,n,q.LEGACY)==v and q.object_at(q.request,reader,q.STATE,n,q.LEGACY)==v for n,v in before.items()),"live snapshots changed")
    q.verify_current_candidate(q.request,product,head)
    print("RESTRICTED WORKER REHEARSAL:",json.dumps({"exactHead":head,"suspension":True,"freshStoreRestart":True,"expiredAssignmentRecovery":True,"crossRunReplayRejected":True,"fixtureClean":True,"originalRevision":15,"finalSeparateRevision":final["revision"],"authenticatedCache":cache_status,"productionActivated":False,"actualModelExecution":False,"scope":"restricted live transport, synthetic reservation only; not a running production worker cutover"},sort_keys=True),flush=True)
if __name__=="__main__":main()
