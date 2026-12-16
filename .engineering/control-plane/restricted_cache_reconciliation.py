"""Protected cache-only qualification; no production state, task or model execution.

First pass: actual bounded historical intake with authenticated GitHub responses.
Second pass: fresh restricted cache instance over the same authenticated
inventory/inbox snapshot, with every additional historical REST call forbidden.
This distinguishes real durable-cache reuse from fresh live inventory coverage.
"""
import copy
import json
import os
import re

import state_qualification as q
from restricted_worker_rehearsal import RehearsalStore, require, PIN
from github_supervisor import (API, QuotaDeferred, HistoricalReceiptCache,
    INBOX, persistent_historical_reconciliation, historical_reconciliation_start)

REHEARSAL_PIN="9e4cd39097864deb7f5ae09341f962d7b9f81b8d"

def admission(tokens):
    """One authenticated preflight per credential; never poll or wait for reset."""
    cores={}
    for role,token in zip(("product","reader","writer"),tokens):
        try:core=q.quota_snapshot(token,role)
        except q.QuotaBlocked:
            print("CACHE QUOTA BLOCKED:",role,flush=True)
            continue
        cores[role]=core
        print("CACHE QUOTA SNAPSHOT:",json.dumps({"credential":role,
            "limit":core["limit"],"remaining":core["remaining"],
            "used":core.get("used",core["limit"]-core["remaining"]),
            "reset":core["reset"]},sort_keys=True),flush=True)
    if len(cores)!=3:return None
    product=cores["product"]
    if product["remaining"]<max(4500,(product["limit"]*90+99)//100):
        return None
    return cores

class SnapshotAPI:
    """Read-only facade; replay exact authenticated inventory pages locally."""
    def __init__(self,api):
        self.api=api;self.budget=api.budget
        self.pages={};self.runs={};self.replay=False;self.replayed_pages=0
        self.deferred_reads=0
    @property
    def category(self):return self.api.category
    @category.setter
    def category(self,value):self.api.category=value
    def call(self,method,path,query=None,body=None):
        if method!="GET" or body is not None:
            raise ValueError("qualification is read-only")
        inventory=path in ("/actions/runs",INBOX)
        key=(path,json.dumps(query,sort_keys=True))
        if self.replay:
            if not inventory:
                self.deferred_reads+=1
                raise QuotaDeferred("cache-only replay; no further historical REST calls")
            if key not in self.pages:raise ValueError("unauthenticated inventory replay page")
            self.replayed_pages+=1
            return copy.deepcopy(self.pages[key])
        result=self.api.call(method,path,query,body)
        if inventory:
            if key in self.pages:raise ValueError("duplicate live inventory page")
            self.pages[key]=copy.deepcopy(result)
            if path=="/actions/runs":
                for r in result["workflow_runs"]:
                    self.runs[(r["id"],r["run_attempt"],r["head_sha"])]=copy.deepcopy(r)
        return result

def receipt_key(e):return (e["id"],e["attempt"],e["head"])

def verify_cache(cache,run,receipt):
    require(cache.lookup(run)==receipt,"exact receipt not recovered")
    require(cache.lookup(dict(run,run_attempt=run["run_attempt"]+1)) is None,"attempt mismatch accepted")
    require(cache.lookup(dict(run,workflow_id=run["workflow_id"]+1)) is None,"workflow mismatch accepted")
    other="0"*40 if run["head_sha"]!="0"*40 else "1"*40
    require(cache.lookup(dict(run,head_sha=other)) is None,"head mismatch accepted")
    cache.remember(run,receipt)
    require(not cache.flush(),"duplicate receipt wrote state")
    conflict=dict(receipt,issue=receipt["issue"]+1)
    try:cache.remember(run,conflict)
    except ValueError:pass
    else:raise ValueError("conflicting receipt accepted")

def main():
    head,tokens=q.guard(os.environ);product,reader,writer=tokens
    with open(os.environ["GITHUB_EVENT_PATH"]) as f:q.verify_trigger(json.load(f),head)
    if admission(tokens) is None:
        print("LIVE CACHE QUALIFICATION:",json.dumps({"status":"DEFERRED","historicalCalls":0,
              "stateWrites":0,"reason":"quota admission or historical reserve"}),flush=True)
        return
    q.verify_current_candidate(q.request,product,head);q.check_environment(q.request,product)
    before={n:q.object_at(q.request,product,q.PRODUCT,n,q.LEGACY) for n in q.NAMES}
    require(all(q.object_at(q.request,reader,q.STATE,n,q.LEGACY)==v for n,v in before.items()),"legacy snapshots differ")
    protected=q.object_at(q.request,reader,q.STATE,q.NAMES[-1],q.DISPOSABLE)
    require(protected[0]==PIN,"original revision-15 fixture changed")
    make=lambda:RehearsalStore(product,reader,writer)
    store=make();initial,sha=store.load()
    target=copy.deepcopy(json.loads(protected[1]));target["revision"]=18
    require(sha==REHEARSAL_PIN and initial==target and initial["lease"] is None
            and HistoricalReceiptCache.FIELD not in initial,"rehearsal fixture not exact clean revision 18")
    # A fresh authoritative API admission after the read-only checks.
    # The existing RequestBudget will retain the 90% floor for each call.
    try:api=API(product,budgeted=True)
    except QuotaDeferred:
        print("LIVE CACHE QUALIFICATION: DEFERRED at second product admission; zero historical calls",flush=True)
        return
    facade=SnapshotAPI(api)
    first=None;second=None;cache_verified=False;cleaned=False
    try:
        if api.budget.remaining<max(4500,(api.budget.limit*90+99)//100):
            print("LIVE CACHE QUALIFICATION: DEFERRED at historical reserve; zero historical calls",flush=True)
            return
        try:first=persistent_historical_reconciliation(facade,historical_reconciliation_start(),store)
        except QuotaDeferred:
            print("LIVE CACHE QUALIFICATION: DEFERRED before inventory completed; no cache claim",flush=True)
            return
        verified=first["new_receipts"]
        require(first["verification_attempts"]<=12 and first["published"]==0
                and first["cache_hits"]==0 and not first["publication_enabled"],"bounded intake invariant")
        report={"inventory":first["inventory"],"verified":len(verified),"verificationAttempts":first["verification_attempts"],
                "unverified":len(first["unverified"]),"unexamined":len(first["unexamined"]),
                "published":0,"completeCoverage":not first["unverified"] and not first["unexamined"]}
        print("LIVE HISTORICAL BATCH:",json.dumps(report,sort_keys=True),flush=True)
        if not verified:
            print("LIVE CACHE QUALIFICATION: INCOMPLETE; no verified receipt persisted",flush=True)
            return
        store.suspend();fresh=make();cache=HistoricalReceiptCache(fresh)
        for e in verified:verify_cache(cache,facade.runs[receipt_key(e)],e)
        # Use the real bounded supervisor entry point again, on the exact
        # authenticated pages already obtained, with a fresh private-state read.
        # No second inventory sweep or attempt/job requests are allowed.
        facade.replay=True
        snapshot=api.telemetry()
        second=persistent_historical_reconciliation(facade,historical_reconciliation_start(),fresh)
        require(api.telemetry()==snapshot,"cache replay consumed historical REST calls")
        require(second["cache_hits"]==len(verified) and second["new_receipts"]==verified
                and second["published"]==0,"persisted reconciliation mismatch")
        cache_verified=True
        print("LIVE AUTHENTICATED CACHE REUSE:",json.dumps({"recovered":len(verified),"cacheHits":second["cache_hits"],
              "replayedAuthenticatedPages":facade.replayed_pages,"policyDeferredReads":facade.deferred_reads,
              "additionalHistoricalRESTCalls":0,"identityMismatchRejected":True,"duplicateWrites":0,
              "conflictingReceiptRejected":True,"scope":"fresh restricted cache over same authenticated inventory snapshot"}),flush=True)
    finally:
        print("LIVE CACHE API TELEMETRY:",json.dumps(api.telemetry(),sort_keys=True),flush=True)
        # Only remove a precisely authenticated cache fixture that this run
        # created. No unknown-state overwrite, quota bypass, or admin cleanup.
        if first is not None and first["new_receipts"]:
            cleanup=make();state,blob=cleanup.load()
            restored=copy.deepcopy(state);rows=restored.pop(HistoricalReceiptCache.FIELD,None)
            expected=copy.deepcopy(initial);expected["revision"]+=1
            require(restored==expected and type(rows) is dict,"unexpected cached fixture state; audit")
            expected_rows={}
            for e in first["new_receipts"]:
                from github_supervisor import historical_identity
                i=historical_identity(facade.runs[receipt_key(e)])
                expected_rows[HistoricalReceiptCache._key(i)]={"identity":i,"receipt":e}
            require(rows==expected_rows,"cache cleanup identity mismatch; audit")
            restored["revision"]+=1
            cleanup.save(state,blob,restored);cleanup.suspend()
            final,final_blob=make().load()
            require(final==restored,"cache cleanup read-back mismatch")
            cleaned=True
            print("LIVE CACHE CLEANUP:",json.dumps({"revision":final["revision"],"blob":final_blob,
                  "activeLease":False,"residualCache":False,"newAssignments":0},sort_keys=True),flush=True)
    if first is not None and cache_verified and cleaned:
        require(q.object_at(q.request,reader,q.STATE,q.NAMES[-1],q.DISPOSABLE)==protected,"original fixture changed")
        require(all(q.object_at(q.request,product,q.PRODUCT,n,q.LEGACY)==v and
                    q.object_at(q.request,reader,q.STATE,n,q.LEGACY)==v for n,v in before.items()),"live state changed")
        q.verify_current_candidate(q.request,product,head)
        for role,token in (("reader",reader),("writer",writer)):
            core=q.quota_snapshot(token,role)
            print("CACHE FINAL QUOTA:",json.dumps({"credential":role,"limit":core["limit"],
              "remaining":core["remaining"],"used":core.get("used",core["limit"]-core["remaining"]),
              "reset":core["reset"]},sort_keys=True),flush=True)
        print("LIVE CACHE QUALIFICATION:",json.dumps({"status":"PASS" if not first["unverified"] else "PARTIAL",
              "exactHead":head,"verifiedReceipts":len(first["new_receipts"]),
              "originalRevision":15,"finalSeparateRevision":20,"cleaned":True,
              "historicalCoverageComplete":not first["unverified"] and not first["unexamined"],
              "productionActivated":False,"publicationCount":0,"inferenceCount":0,
              "independentAcceptance":False},sort_keys=True),flush=True)

if __name__=="__main__":main()
