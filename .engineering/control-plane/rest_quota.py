"""Inactive shared REST reservation candidate using existing authenticated ledger CAS.

One conservative pool across participating workflow processes; no claim that
GitHub connector traffic or unadopted workflows is intercepted. An open
reservation is never automatically released or refunded at reset. Only the
trusted caller's exact completion accounting can settle it. No tokens stored.
"""
import copy
import re
from ledger import Conflict, SHA
from state_qualification import ADMISSION, MIN_BUFFER

FIELD="restQuotaReservationsV1"
LIMIT=512
ACTORS=frozenset({"release","device","multimodal","multi-model","qa","historical-cache","supervisor"})
CAPS={"routine":96,"historical":32}
FLOORS={"routine":65,"historical":90}
IDENTITY=re.compile(r"[1-9][0-9]*:[1-9][0-9]*:[A-Za-z0-9_-]{1,64}")

class ReservationDeferred(ValueError):pass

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

def reserve(state,identity,actor,head,category,core):
    if (not isinstance(identity,str) or not IDENTITY.fullmatch(identity) or actor not in ACTORS
        or not isinstance(head,str) or not SHA.fullmatch(head) or category not in CAPS
        or type(core) is not dict or any(type(core.get(k)) is not int for k in ("limit","remaining","reset"))
        or core["limit"]<=0 or not 0<=core["remaining"]<=core["limit"] or core["reset"]<=0):
        raise ValueError("invalid REST reservation request")
    existing=rows(state)
    if identity in existing:raise ReservationDeferred("REST reservation identity already used")
    if len(existing)>=LIMIT:raise ReservationDeferred("REST reservation capacity requires independent audit")
    # Unknown quota-pool equivalence is treated conservatively. Count every
    # outstanding grant, including old windows, until it is explicitly settled.
    held=sum(r["granted"] for r in existing.values() if r["status"]=="open")
    floor=max(MIN_BUFFER,(core["limit"]*FLOORS[category]+99)//100)
    cap=min(CAPS[category],core["limit"]*(25 if category=="routine" else 10)//100)
    grant=min(cap,core["remaining"]-floor-held)
    if core["remaining"]<ADMISSION or grant<=0:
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
    def reserve(self,identity,actor,head,category,core):
        return self._apply(lambda s:reserve(s,identity,actor,head,category,core))
    def settle(self,identity,actor,head,consumed):
        return self._apply(lambda s:(settle(s,identity,actor,head,consumed),None))
