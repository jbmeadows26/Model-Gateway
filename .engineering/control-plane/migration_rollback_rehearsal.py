"""Isolated rollback rehearsal against authenticated legacy snapshots.
No real state writes or activation; all migration and recovery mutations are
performed in an in-memory HTTP transport with synthetic credentials.
"""
import base64
import copy
import io
import json
import os
import time
from urllib.error import HTTPError
from unittest.mock import patch
import ledger
import state_boundary as boundary
import state_qualification as q

def require(value,message):
    if not value:raise ValueError(message)

def denied(call):
    try:call()
    except (ValueError,ledger.Conflict):return
    raise ValueError("expected denial missing")

def snapshot(token):
    q.admitted(q.quota_snapshot,token,"product")
    return {name:q.object_at(q.request,token,q.PRODUCT,name,q.LEGACY) for name in q.NAMES}

def rehearse(original,head):
    # The existing four-file scope is unchanged. The cloned transport has
    # no route to the network, even if the adapter attempts an invalid call.
    legacy=copy.deepcopy(original);shadow=copy.deepcopy(original)
    lock_name=q.NAMES[-1]
    lock_url=ledger.API_BASE+q.LOCK
    ledger_name=q.NAMES[0]
    state_query=boundary.STATE_QUERY
    product_token="rehearsal-product-read-only-fixture"
    state_token="rehearsal-state-writer-fixture"
    recovery_token="rehearsal-local-recovery-fixture"
    counts={"shadowWrites":0,"legacyFixtureWrites":0,"staleConflicts":0}
    class Response:
        def __init__(self,result):
            self.raw=json.dumps(result).encode();self.status=200;self.headers={"X-RateLimit-Remaining":"4999"}
        def read(self,n):return self.raw[:n]
        def __enter__(self):return self
        def __exit__(self,*args):return False
    class Transport:
        def open(self,req,timeout):
            method=req.get_method();url=req.full_url
            auth=req.get_header("Authorization")
            is_state=url.startswith(boundary.STATE_BASE+"/")
            base=boundary.STATE_BASE if is_state else ledger.API_BASE
            path=url[len(base):]
            target=shadow if is_state else legacy
            suffix=state_query if method=="GET" else ""
            names={"/contents/.engineering/"+n+suffix:n for n in q.NAMES}
            require(path in names,"isolated rehearsal outside four state paths")
            name=names[path]
            expected="Bearer "+(state_token if is_state else (product_token if method=="GET" else recovery_token))
            require(auth==expected,"isolated credential boundary crossed")
            current,raw=target[name]
            if method=="GET":
                return Response({"sha":current,"encoding":"base64","content":base64.b64encode(raw).decode()})
            require(method=="PUT" and name==lock_name,"only disposable lock fixture may change")
            body=json.loads(req.data)
            require(body["branch"]==ledger.BRANCH,"unexpected fixture branch")
            if body["sha"]!=current:
                counts["staleConflicts"]+=1
                raise HTTPError(url,409,"fixture CAS conflict",{"X-RateLimit-Remaining":"4999"},io.BytesIO(b""))
            data=base64.b64decode(body["content"],validate=True)
            old=json.loads(raw);new=json.loads(data)
            ledger.validate(old);ledger.validate(new)
            require(new["revision"]==old["revision"]+1,"non-monotonic isolated state")
            sha=q.blob_sha(data);target[name]=(sha,data)
            counts["shadowWrites" if is_state else "legacyFixtureWrites"]+=1
            return Response({"content":{"sha":sha}})
    transport=Transport()
    def read(store,name):
        obj=store.request("GET",ledger.API_BASE+"/contents/.engineering/"+name+state_query)
        raw=base64.b64decode(obj["content"],validate=True)
        require(q.blob_sha(raw)==obj["sha"],"isolated snapshot digest mismatch")
        return obj["sha"],raw
    def write(store,previous,updated):
        raw=q.state_bytes(updated)
        result=store.request("PUT",lock_url,{"branch":ledger.BRANCH,"sha":previous[0],
             "message":"EG94: isolated rollback rehearsal","content":base64.b64encode(raw).decode()})
        require(result["content"]["sha"]==q.blob_sha(raw),"isolated write digest mismatch")
        return q.blob_sha(raw),raw
    with patch("ledger.build_opener",return_value=transport),patch("state_boundary.build_opener",return_value=transport),patch("state_boundary.quota_snapshot",return_value={"limit":5000,"remaining":5000,"reset":1}):
        # Never change even the process's migration flags to true. Instantiate
        # the existing adapter directly with synthetic test-only credentials.
        require(os.environ.get("EG94_STATE_MIGRATION_READY")=="false","migration flag not explicitly false")
        require(os.environ.get("EG94_HOSTED_INFERENCE_APPROVED")=="false","hosted flag not explicitly false")
        denied(lambda:boundary.state_store_from_env(writable=True))
        product=ledger.GitHubStore(product_token)
        migrated=boundary.SeparatedStateStore(product_token,state_token,writable=True)
        require(all(read(product,n)==read(migrated,n)==original[n] for n in q.NAMES),"copy mismatch")
        live,sha=product.load();candidate,csha=migrated.load()
        require((live,sha)==(candidate,csha) and live["lease"] is None,"legacy ledger not quiescent")
        now=int(time.time())
        original_plan=ledger.plan(live,now)
        initial=json.loads(original[lock_name][1]);ledger.validate(initial)
        require(initial["lease"] is None and len(initial["tasks"])==1
                and initial["tasks"][0]["id"]=="EG94-lock-qualification","lock fixture not idle")
        ready=copy.deepcopy(initial);ready["revision"]+=1
        ready["tasks"][0].update(state="ready",attempts=0)
        fresh=write(migrated,original[lock_name],ready)
        claimed=ledger.claim(ready,"isolated-rollback-rehearsal",head,now)
        winning=write(migrated,fresh,claimed)
        denied(lambda:write(migrated,fresh,claimed))
        require(ledger.plan(claimed,now)["action"]=="busy","lease was not reserved")
        released=ledger.fail(claimed,claimed["lease"]["owner"],claimed["lease"]["nonce"],head,now)
        final=write(migrated,winning,released)
        require(released["lease"] is None and released["revision"]==initial["revision"]+3,"shadow lease not released")
        require(read(migrated,lock_name)==final and read(product,lock_name)==original[lock_name],"state route or isolation failed")
        # Reconcile post-cutover progress back to a legacy clone one revision
        # at a time rather than overwriting with an old snapshot. No live
        # writer or administrative GitHub token participates.
        recovery=ledger.GitHubStore(recovery_token)
        prior=original[lock_name]
        for state in (ready,claimed,released):prior=write(recovery,prior,state)
        require(prior==final and read(product,lock_name)==read(migrated,lock_name),"rollback reconciliation mismatch")
        for name in q.NAMES:
            if name!=lock_name:require(read(product,name)==read(migrated,name)==original[name],"unrelated state changed")
        again,again_sha=product.load()
        require((again,again_sha)==(live,sha) and ledger.plan(again,now)==original_plan,"legacy planner changed")
        denied(lambda:boundary.state_store_from_env(writable=True))
        require(counts=={"shadowWrites":3,"legacyFixtureWrites":3,"staleConflicts":1},"unexpected rehearsal write count")
    return {"legacySnapshotFiles":len(original),"samePlannerDecision":True,"shadowMigrationCopy":True,
        "shadowLeaseReleased":True,"staleCASRejected":True,"rollbackReconciled":True,
        "unrelatedStatePreserved":True,"finalShadowLockRevision":released["revision"],
        "counts":counts,"realStateWrites":0,"migrationActivated":False,
        "scope":"local shadow transport; not live production cutover or production credential qualification"}

def main():
    head=os.environ["GITHUB_SHA"]
    require(ledger.SHA.fullmatch(head),"invalid candidate")
    token=os.environ["GH_TOKEN"]
    q.admitted(q.quota_snapshot,token,"product")
    q.verify_current_candidate(q.request,token,head)
    before=snapshot(token)
    report=rehearse(before,head)
    after=snapshot(token)
    q.verify_current_candidate(q.request,token,head)
    require(after==before,"remote snapshots changed concurrently; audit")
    report["remoteSnapshotFilesUnchanged"]=len(after)
    print("ISOLATED MIGRATION ROLLBACK:",json.dumps(report,sort_keys=True),flush=True)
if __name__=="__main__":main()
