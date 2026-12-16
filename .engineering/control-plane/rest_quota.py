"""Inactive shared REST reservation candidate using existing authenticated ledger CAS.

One conservative pool across participating workflow processes; no claim that
GitHub connector traffic or unadopted workflows is intercepted. An open
reservation is never automatically released or refunded at reset. Only the
trusted caller's exact completion accounting can settle it. No tokens stored.
"""
import copy
import json
import re
from typing import NamedTuple
from ledger import Conflict, SHA
from state_qualification import ADMISSION, MIN_BUFFER

FIELD="restQuotaReservationsV1"
LIMIT=512
ACTORS=frozenset({"release","device","multimodal","multi-model","qa","historical-cache","supervisor"})
CAPS={"routine":96,"historical":32}
FLOORS={"routine":65,"historical":90}
IDENTITY=re.compile(r"[1-9][0-9]*:[1-9][0-9]*:[A-Za-z0-9_-]{1,64}")

class ReservationDeferred(ValueError):pass

class QuotaSnapshot(NamedTuple):
    """Trusted client's ledger watermark captured BEFORE its quota reading.

    Frozen primitive fields and serialized records avoid accidental mutation.
    This is an internal accounting contract, not a new credential boundary.
    """
    limit: int
    remaining: int
    reset: int
    revision: int
    baseline: str

def valid_core(core):
    return (type(core) is dict and all(type(core.get(k)) is int for k in ("limit","remaining","reset"))
            and core["limit"]>0 and 0<=core["remaining"]<=core["limit"] and core["reset"]>0)

def rows(state):
    value=state.get(FIELD,{})
    if type(value) is not dict or len(value)>LIMIT:raise ValueError("invalid REST reservation ledger")
    for key,r in value.items():
        if (not isinstance(key,str) or not IDENTITY.fullmatch(key) or type(r) is not dict
            or set(r)!={"actor","head","category","limit","reset","granted","consumed","status"}
            or r["actor"] not in ACTORS or r["category"] not in CAPS
            or not isinstance(r["head"],str) or not SHA.fullmatch(r["head"])
            or type(r["limit"]) is not int or r["limit"]<=0
            or type(r["reset"]) is not int or r["reset"]<=0
            or type(r["granted"]) is not int or not 0<r["granted"]<=CAPS[r["category"]]
            or r["status"] not in ("open","settled")
            or (r["status"]=="open" and r["consumed"] is not None)
            or (r["status"]=="settled" and (type(r["consumed"]) is not int or not 0<=r["consumed"]<=r["granted"]))):
            raise ValueError("invalid REST reservation record")
    return copy.deepcopy(value)

def snapshot_baseline(state,existing,snapshot):
    """Reject missing/rewritten history; exempt only already-settled records.

    Capture before reading quota means a settlement in the read-to-measure
    gap may be counted twice, but cannot disappear from a stale reservation.
    """
    if (type(snapshot.revision) is not int or type(state.get("revision")) is not int
        or not 0<=snapshot.revision<=state["revision"] or not isinstance(snapshot.baseline,str)):
        raise ValueError("invalid REST quota watermark")
    prior=rows({FIELD:json.loads(snapshot.baseline)})
    if snapshot.revision==state["revision"] and prior!=existing:
        raise ValueError("REST reservation history changed without revision")
    for key,record in prior.items():
        current=existing.get(key)
        if current==record:continue
        if (record["status"]!="open" or current is None or current["status"]!="settled"
            or dict(current,status="open",consumed=None)!=record):
            raise ValueError("REST reservation history rewritten; audit")
    return {key for key,record in prior.items() if record["status"]=="settled"}

def reserve(state,identity,actor,head,category,core):
    snapshot=core if isinstance(core,QuotaSnapshot) else None
    if snapshot is not None:
        core={"limit":snapshot.limit,"remaining":snapshot.remaining,"reset":snapshot.reset}
    if (not isinstance(identity,str) or not IDENTITY.fullmatch(identity) or actor not in ACTORS
        or not isinstance(head,str) or not SHA.fullmatch(head) or category not in CAPS
        or not valid_core(core)):
        raise ValueError("invalid REST reservation request")
    existing=rows(state)
    if identity in existing:raise ReservationDeferred("REST reservation identity already used")
    if len(existing)>=LIMIT:raise ReservationDeferred("REST reservation capacity requires independent audit")
    accounted=snapshot_baseline(state,existing,snapshot) if snapshot is not None else set()
    # Count all outstanding grants (including old windows). A grant that
    # settled after the pre-measurement watermark is replaced by its actual
    # consumption, not zero. Unbound legacy readings conservatively count
    # every settled receipt; a reset timestamp alone cannot refund a grant.
    held=sum(r["granted"] if r["status"]=="open" else r["consumed"]
             for key,r in existing.items() if r["status"]=="open" or key not in accounted)
    # Every outstanding reservation carries its protected floor. A lower
    # priority client cannot spend the headroom of an active higher-priority
    # grant. Apply the highest percentage to this measurement and retain
    # the absolute floor of each open record (quota pool equivalence is
    # unproven). This includes abandoned/old-window grants until settlement.
    # Evaluate inside each CAS attempt, not against the captured watermark.
    active=[r for r in existing.values() if r["status"]=="open"]
    strictest=max([FLOORS[category]]+[FLOORS[r["category"]] for r in active])
    floor=max([MIN_BUFFER,(core["limit"]*strictest+99)//100]+
              [(r["limit"]*FLOORS[r["category"]]+99)//100 for r in active])
    cap=min(CAPS[category],core["limit"]*(25 if category=="routine" else 10)//100)
    available=core["remaining"]-held
    grant=min(cap,available-floor)
    if available<ADMISSION or grant<=0:
        raise ReservationDeferred("shared REST quota reserve insufficient")
    out=copy.deepcopy(state)
    existing[identity]={"actor":actor,"head":head,"category":category,"limit":core["limit"],
        "reset":core["reset"],"granted":grant,"consumed":None,"status":"open"}
    out[FIELD]=existing;out["revision"]+=1
    return out,grant

def settle(state,identity,actor,head,consumed):
    existing=rows(state);r=existing.get(identity)
    if (r is None or r["status"]!="open" or (r["actor"],r["head"])!=(actor,head)
        or type(consumed) is not int or not 0<=consumed<=r["granted"]):
        raise ValueError("invalid or replayed REST settlement")
    r.update(status="settled",consumed=consumed)
    out=copy.deepcopy(state);out[FIELD]=existing;out["revision"]+=1
    return out

def attribution(state):
    report={a:{"open":0,"settled":0,"consumed":0,"unresolvedGrant":0} for a in sorted(ACTORS)}
    for r in rows(state).values():
        a=report[r["actor"]];a[r["status"]]+=1
        if r["status"]=="open":a["unresolvedGrant"]+=r["granted"]
        else:a["consumed"]+=r["consumed"]
    return report

class Coordinator:
    """CAS serializes independently running trusted clients, never raw tokens."""
    def __init__(self,store):self.store=store
    def _apply(self,operation):
        for _ in range(3):
            state,sha=self.store.load()
            updated,value=operation(state)
            try:self.store.save(state,sha,updated)
            except Conflict:continue
            return value
        raise ReservationDeferred("REST reservation CAS contention; defer")
    def capture(self,measure):
        # Keep this exact baseline over every CAS retry. Never rebind an old
        # reading to a newer ledger or infer that reset implies replenishment.
        state,_=self.store.load()
        revision=state.get("revision")
        if type(revision) is not int or revision<0:raise ValueError("invalid ledger revision")
        baseline=json.dumps(rows(state),sort_keys=True,separators=(",",":"))
        core=measure()
        if not valid_core(core):raise ValueError("invalid authenticated quota reading")
        return QuotaSnapshot(core["limit"],core["remaining"],core["reset"],revision,baseline)
    def reserve(self,identity,actor,head,category,core):
        return self._apply(lambda s:reserve(s,identity,actor,head,category,core))
    def settle(self,identity,actor,head,consumed):
        return self._apply(lambda s:(settle(s,identity,actor,head,consumed),None))
