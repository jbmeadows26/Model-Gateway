"""Stage 4 assignment enrollment and logical-receipt CAS policy.
No network, model execution, state credential acquisition, or promotion.
Trusted dispatcher supplies assignment and current API metadata; producer
artifacts cannot choose their own task, challenge or execution identity.
The existing state store interface provides CAS. Actual live state access and
independent role acceptance remain separate gates.
"""
import copy
import hashlib
import io
import json
import re
import secrets
import zipfile
from ledger import Conflict, validate

REPO = "jbmeadows26/Model-Gateway"
REPO_ID = 1476433555
BASELINE = "3b5e2a37c504107b2c72d9e1dd3cd289ccfd80f1"
ROLES = frozenset(("release", "device", "multimodal", "multi-model", "qa"))
SHA = re.compile(r"[0-9a-f]{40}")
HEX = re.compile(r"[0-9a-f]{64}")
NAME = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_.:/ -]{0,159}")
WORKFLOW = re.compile(r"\.github/workflows/[a-zA-Z0-9_.-]+\.yml")
A_FIELDS = {"role","task","sourceHead","sourceBranch","checkoutHead","workflow","jobName","steps","contractSha256"}
I_FIELDS = {"run","job","head","attempt"}
E_FIELDS = {"schema","assignmentKey","assignmentSha256","identity","challenge","candidateSha256","contractSha256","resultSha256"}
LIMIT = 64

def require(ok):
    if not ok:
        raise ValueError("stage4 evidence or state rejected")

def canonical(value):
    return json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()

def digest(raw):
    return hashlib.sha256(raw).hexdigest()

def hex64(x):
    return type(x) is str and HEX.fullmatch(x) is not None

def sha40(x):
    return type(x) is str and SHA.fullmatch(x) is not None

def positive(x):
    return type(x) is int and x>0

def named(x):
    return type(x) is str and NAME.fullmatch(x) is not None

def assignment(a):
    require(type(a) is dict and set(a)==A_FIELDS and type(a["role"]) is str and a["role"] in ROLES
            and named(a["task"]) and sha40(a["sourceHead"]) and sha40(a["checkoutHead"]) and named(a["sourceBranch"])
            and type(a["workflow"]) is str and WORKFLOW.fullmatch(a["workflow"])
            and named(a["jobName"]) and type(a["steps"]) is list
            and 0<len(a["steps"])<=20 and all(named(s) for s in a["steps"])
            and len(set(a["steps"]))==len(a["steps"]) and hex64(a["contractSha256"]))
    # The logical ID does not depend on run, attempt, candidate, or source
    # head. Changing the contract or source for the same task is a conflict,
    # not a new logical assignment. Trusted dispatch owns the task namespace.
    return digest(canonical([a["role"],a["task"]]))

def identity(i):
    return (type(i) is dict and set(i)==I_FIELDS and positive(i["run"]) and positive(i["job"])
            and sha40(i["head"]) and type(i["attempt"]) is int and i["attempt"]==1)

def source_identity(a, expected, run, jobs):
    """Authenticate the expected fresh source job against independently read metadata."""
    assignment(a)
    require(identity(expected) and expected["head"]==a["sourceHead"])
    require(type(run["id"]) is int and run["id"]==expected["run"]
            and type(run["run_attempt"]) is int and run["run_attempt"]==1
            and run["head_sha"]==a["sourceHead"] and run["head_branch"]==a["sourceBranch"]
            and run["event"] in ("push","workflow_dispatch")
            and run["path"].split("@")[0]==a["workflow"]
            and run["repository"]["full_name"]==run["head_repository"]["full_name"]==REPO
            and run["repository"]["id"]==run["head_repository"]["id"]==REPO_ID
            and (run["status"]=="in_progress" or (run["status"]=="completed" and run["conclusion"] in ("success","failure"))))
    rows=jobs["jobs"]
    require(type(jobs["total_count"]) is int and 0<len(rows)==jobs["total_count"]<=100
            and all(positive(j["id"]) and type(j["run_id"]) is int and j["run_id"]==expected["run"]
                    and type(j["run_attempt"]) is int and j["run_attempt"]==1
                    and j["head_sha"]==a["sourceHead"] for j in rows)
            and len({j["id"] for j in rows})==len(rows))
    hits=[j for j in rows if j["name"]==a["jobName"]]
    require(len(hits)==1 and hits[0]["id"]==expected["job"]
            and hits[0]["status"]=="completed" and hits[0]["conclusion"]=="success")
    for step in a["steps"]:
        require([s["conclusion"] for s in hits[0]["steps"] if s["name"]==step]==["success"])
    # A mixed terminal Stage4 run is never globally accepted. Preserve
    # an independently authenticated successful role only when its own
    # consumer also completed and an explicitly unrelated role failed.
    if run["status"]=="completed" and run["conclusion"]=="failure":
        require(a["workflow"]==".github/workflows/eg94-parallel-qualification.yml"
                and a["jobName"]=="stage4-"+a["role"])
        consumer="stage4-authenticate ("+a["role"]+")"
        checks=[j for j in rows if j["name"]==consumer]
        require(len(checks)==1 and checks[0]["status"]=="completed"
                and checks[0]["conclusion"]=="success")
        for step in ("Authenticate immutable role artifact from separate trusted runner",
                     "Upload authenticated role evidence"):
            require([x["conclusion"] for x in checks[0]["steps"] if x["name"]==step]==["success"])
        others={"stage4-"+role for role in ROLES if role!=a["role"]}|{
                 "stage4-authenticate ("+role+")" for role in ROLES if role!=a["role"]}
        require(any(j["name"] in others and j["status"]=="completed"
                    and j["conclusion"]=="failure" for j in rows))
    return copy.deepcopy(expected)

def enroll(a, expected, challenge, contract, run, jobs, artifact, listing, artifact_id, archive_sha, raw_zip):
    """Authenticate new raw candidate and result bytes, NOT their correctness.
    The trusted dispatcher supplies the contract, expected job and challenge;
    caller must fetch metadata from GitHub, not from the worker archive.
    Independent role scoring/guard/corroboration are required before parity.
    """
    key=assignment(a)
    i=source_identity(a,expected,run,jobs)
    require(hex64(challenge) and type(contract) is bytes and 0<len(contract)<=65536
            and digest(contract)==a["contractSha256"] and positive(artifact_id)
            and hex64(archive_sha) and type(raw_zip) is bytes
            and 0<len(raw_zip)<=16_000_000 and digest(raw_zip)==archive_sha)
    artifact_name="stage4-"+key
    require(type(artifact["id"]) is int and artifact["id"]==artifact_id
            and artifact["name"]==artifact_name and artifact["expired"] is False
            and artifact["digest"]=="sha256:"+archive_sha)
    w=artifact["workflow_run"]
    require(type(w["id"]) is int and w["id"]==i["run"] and w["head_sha"]==i["head"]
            and w["head_branch"]==a["sourceBranch"]
            and w["repository_id"]==w["head_repository_id"]==REPO_ID)
    rows=listing["artifacts"]
    require(type(listing["total_count"]) is int and len(rows)==listing["total_count"]<=100)
    matches=[r for r in rows if r["name"]==artifact_name]
    require(len(matches)==1 and type(matches[0]["id"]) is int and matches[0]["id"]==artifact_id
            and matches[0]["digest"]==artifact["digest"] and matches[0]["expired"] is False)
    with zipfile.ZipFile(io.BytesIO(raw_zip)) as z:
        infos=z.infolist()
        names={"envelope.json","candidate.bin","contract.json","result.json"}
        require(len(infos)==4 and {x.filename for x in infos}==names
                and all(not x.is_dir() and 0<x.file_size<=4_000_000 for x in infos))
        parts={x.filename:z.read(x) for x in infos}
    e=json.loads(parts["envelope.json"])
    require(type(e) is dict and set(e)==E_FIELDS and type(e["schema"]) is int and e["schema"]==1
            and identity(e["identity"]) and e["identity"]==i and e["assignmentKey"]==key
            and e["assignmentSha256"]==digest(canonical(a)) and e["challenge"]==challenge
            and parts["contract.json"]==contract and e["contractSha256"]==digest(contract)
            and e["candidateSha256"]==digest(parts["candidate.bin"])
            and e["resultSha256"]==digest(parts["result.json"]))
    # A well-bound artifact can still contain a wrong model answer, missing
    # guard or unsafe result. No evidence field grants acceptance or authority.
    require(type(json.loads(parts["result.json"])) is dict)
    return {"assignmentKey":key,"assignmentSha256":digest(canonical(a)),
            "identity":i,"challenge":challenge,"artifact":artifact_id,"archiveSha256":archive_sha,
            "candidateSha256":e["candidateSha256"],"contractSha256":e["contractSha256"],
            "resultSha256":e["resultSha256"],"status":"awaiting_independent_approval",
            "authorization":"BLOCKED","parityCredit":0}

def entries(state):
    validate(state)
    rows=state.get("stage4Assignments",{})
    require(type(rows) is dict and len(rows)<=LIMIT)
    for key,r in rows.items():
        require(hex64(key) and type(r) is dict
                and set(r)=={"assignment","challenge","identity","lease","receipt","status"}
                and assignment(r["assignment"])==key and hex64(r["challenge"])
                and r["status"] in ("reserved","awaiting_independent_approval","audit"))
        require(identity(r["identity"]) and r["identity"]["head"]==r["assignment"]["sourceHead"])
        if r["status"]=="reserved":
            l=r["lease"]
            require(type(l) is dict and set(l)=={"owner","nonce","expires"}
                    and named(l["owner"]) and hex64(l["nonce"]) and positive(l["expires"])
                    and r["receipt"] is None)
        else:
            require(r["lease"] is None)
            if r["status"]=="awaiting_independent_approval":
                q=r["receipt"]
                require(type(q) is dict and q["assignmentKey"]==key
                        and q["assignmentSha256"]==digest(canonical(r["assignment"]))
                        and identity(q["identity"]) and q["identity"]==r["identity"]
                        and q["challenge"]==r["challenge"] and q["authorization"]=="BLOCKED"
                        and type(q["parityCredit"]) is int and q["parityCredit"]==0)
            else:
                require(r["receipt"] is None)
    return rows

def reserve(state,a,expected,challenge,owner,now,nonce):
    key=assignment(a); rows=entries(state)
    require(identity(expected) and expected["head"]==a["sourceHead"] and hex64(challenge)
            and named(owner) and positive(now) and hex64(nonce))
    if key in rows:
        r=rows[key]
        # Never replace an existing logical assignment or reopen a completed
        # one merely by generating a new run/challenge or source candidate.
        require(r["assignment"]==a and r["identity"]==expected and r["challenge"]==challenge)
        if r["status"]=="reserved" and now>=r["lease"]["expires"]:
            return expire_assignment(state,key,now)
        return None
    require(len(rows)<LIMIT)
    out=copy.deepcopy(state)
    out.setdefault("stage4Assignments",{})[key]={"assignment":copy.deepcopy(a),
        "challenge":challenge,"identity":copy.deepcopy(expected),
        "lease":{"owner":owner,"nonce":nonce,"expires":now+900},
        "receipt":None,"status":"reserved"}
    out["revision"]+=1;entries(out)
    return out

def expire_assignment(state,key,now):
    rows=entries(state)
    r=rows[key]
    require(positive(now) and r["status"]=="reserved" and now>=r["lease"]["expires"])
    out=copy.deepcopy(state)
    out["stage4Assignments"][key].update(lease=None,status="audit")
    out["revision"]+=1;entries(out)
    return out

def settle(state,a,expected,challenge,owner,nonce,now,*,contract,run,jobs,artifact,listing,artifact_id,archive_sha,raw_zip):
    # Re-authenticate raw evidence on every CAS retry; never accept a caller's
    # preconstructed "passed" receipt or a state transition based on status.
    key=assignment(a); rows=entries(state);r=rows[key]
    require(r["assignment"]==a and identity(expected) and expected==r["identity"]
            and challenge==r["challenge"] and positive(now))
    receipt=enroll(a,expected,challenge,contract,run,jobs,artifact,listing,artifact_id,archive_sha,raw_zip)
    if r["status"]=="awaiting_independent_approval":
        require(r["receipt"]==receipt)
        return None
    require(r["status"]=="reserved" and named(owner) and hex64(nonce) and now<r["lease"]["expires"]
            and r["lease"]["owner"]==owner and r["lease"]["nonce"]==nonce)
    out=copy.deepcopy(state)
    out["stage4Assignments"][key].update(lease=None,receipt=receipt,status="awaiting_independent_approval")
    out["revision"]+=1;entries(out)
    return out

def cas_apply(store,operation):
    """Existing ledger load/save interface; bounded conflict reload, no retry
    of model execution. Caller must supply an authorized isolated state store.
    """
    for _ in range(3):
        state,blob=store.load()
        updated=operation(state)
        if updated is None:
            return False
        try:
            store.save(state,blob,updated)
            return True
        except Conflict:
            continue
    raise Conflict("stage4 logical assignment CAS exhausted")
