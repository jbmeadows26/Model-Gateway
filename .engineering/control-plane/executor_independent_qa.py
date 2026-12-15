"""Read-only, source-pinned independent QA execution boundary.

Engineering supplies the transport, not the independent verdict. A separate
QA policy must be authored/reviewed by #002 and frozen before enrollment.
Owner inputs select evidence only; they cannot supply a verdict or code.
"""
import base64
import hashlib
import os
import pathlib
import sys

sys.path.insert(0,str(pathlib.Path(__file__).resolve().parent))
import executor_custody as c

REVIEWER=c.INDEPENDENT_REVIEWER_PATH
CUSTODY=".engineering/control-plane/executor_custody.py"
PROBE=".engineering/control-plane/executor_provenance_probe.py"
TESTS=".engineering/control-plane/test_executor_custody.py"
PATHS=(c.WORKFLOW,CUSTODY,PROBE,TESTS)
DEV="engineering/control-plane"
JOB="executor-independent-qa"
STEP="Derive independent candidate security disposition"
PRE_JOB="executor-reviewer-preflight"
PRE_STEP="Verify read-only reviewer evidence transport without acceptance"
REHEARSAL={"candidate":"fc6066ae0204263ae702c92e5cba328b855fd52d",
           "ci_run":49615533772,"provenance_run":49615519528}
DENIALS=(
 "actual unrelated-job claim rejected despite immutable valid structure",
 "skipped authorization job","wrong producer step","lookalike from unrelated job",
 "modified candidate or source","fabricated QA verdict","forged reviewer source",
 "genuine unrelated historical run","forged dispatch/child receipt",
 "shared bot or owner impersonation","owner-authored QA cannot enroll reviewer")
ALLOWS=("actual exact producer job and log receipt authenticated",
        "actual immutable claim origin authenticated",
        "forged claim structurally valid on actual GitHub ref")

class ReadOnly(c.API):
    def call(self,method,path,payload=None,expected=(200,)):
        c.need(method=="GET" and payload is None,"reviewer write denied")
        return super().call(method,path,payload,expected)

def request(raw):
    value=c.strict_json(raw)
    c.need(type(value) is dict and set(value)=={"candidate","ci_run","provenance_run"}
           and c.sha40(value["candidate"]) and c.pos(value["ci_run"])
           and c.pos(value["provenance_run"]),"only exact candidate/evidence identifiers allowed")
    return value

def source_data(api,head,path):
    obj=api.get("/contents/"+path+"?ref="+head)
    c.need(obj.get("type")=="file" and obj.get("path")==path
           and obj.get("encoding")=="base64" and c.sha40(obj.get("sha"))
           and type(obj.get("size")) is int and 0<obj["size"]<=524288,
           "candidate source unavailable")
    raw=base64.b64decode("".join(obj["content"].splitlines()),validate=True)
    c.need(len(raw)==obj["size"] and hashlib.sha1(
        ("blob "+str(len(raw))+"\0").encode()+raw).hexdigest()==obj["sha"],
        "candidate source blob mismatch")
    return {"blob":obj["sha"],"sha256":hashlib.sha256(raw).hexdigest(),
            "source":raw.decode("utf-8")}

def log_has(log, marker):
    import re
    return sum(re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z "
                            +re.escape(marker),line) is not None for line in log.splitlines())==1

def observe(api,selection):
    head=selection["candidate"];rid=selection["provenance_run"]
    ci=c.security_evidence(api,head,selection["ci_run"])
    run=api.get("/actions/runs/"+str(rid))
    c.verify_run(run,head,DEV,"push",c.WORKFLOW,c.OWNER,True)
    rows=api.get("/actions/runs/"+str(rid)+"/attempts/1/jobs?per_page=100")
    jobs=rows["jobs"]
    c.need(rows["total_count"]==len(jobs)<=100,"incomplete provenance jobs")
    checks={}
    for name,step in (("executor-provenance-producer","Produce synthetic provenance evidence"),
                      ("executor-provenance-adversary","Produce unrelated lookalike receipt"),
                      ("executor-provenance-consumer","Verify actual producer and reject forged provenance")):
        job=c.exact_job(api,rid,head,DEV,c.OWNER,name,step)
        checks[name]={"job":job,"log":api.job_log(job)}
    consumer=checks["executor-provenance-consumer"]["log"]
    producer=checks["executor-provenance-producer"]["log"]
    c.need(all(log_has(consumer,"LIVE DENY: "+m) for m in DENIALS)
           and all(log_has(consumer,"LIVE PASS: "+m) for m in ALLOWS)
           and log_has(producer,"LIVE DENY: persistent duplicate claim rejected")
           and log_has(producer,"PASS: duplicate creation, valid fast-forward and deletion denied"),
           "required live adversarial controls incomplete")
    a={"mode":"provenance-test","head":head}
    record,sha=c.read_claim(api,a,"request")
    c.need(record==c.record(a,"request",rid,rid),"wrong authenticated claim")
    forged,forged_sha=c.read_claim(api,a,"native-dispatch",creation_readback=True)
    c.need(forged==c.record(a,"native-dispatch",rid,rid,123),"wrong adversarial fixture")
    try:
        c.read_claim(api,a,"native-dispatch")
    except c.Denied:
        pass
    else:
        raise c.Denied("unrelated claim unexpectedly authorized")
    sources={p:source_data(api,head,p) for p in PATHS}
    return sources,{"ci_run":ci,"provenance_run":rid,
        "sources":{p:{k:v[k] for k in ("blob","sha256")} for p,v in sources.items()},
        "jobs":{k:{"job":v["job"],"log_sha256":c.digest(v["log"])} for k,v in checks.items()},
        "claim":sha,"denied_claim":forged_sha,"allow":list(ALLOWS),"deny":list(DENIALS),
        "persistent_replay_denied":True,"mutation_denied":True}

def independent_policy(sources,evidence,reviewer_head):
    # Enrollment is deliberately absent. The independent #002 reviewer owns
    # this decision function and must assess actual candidate source as data.
    # It must not accept a supplied verdict, merely green CI or a comment.
    return False

def main(mode):
    env=os.environ
    head=env["GITHUB_SHA"];rid=int(env["GITHUB_RUN_ID"])
    pre=mode=="preflight"
    branch=DEV if pre else c.INDEPENDENT_REVIEWER_BRANCH
    c.need(mode in {"preflight","review"} and env["GITHUB_REPOSITORY"]==c.REPO
           and env["GITHUB_REPOSITORY_ID"]==str(c.REPO_ID)
           and env["GITHUB_REF"]=="refs/heads/"+branch and env["GITHUB_WORKFLOW_SHA"]==head
           and env["GITHUB_WORKFLOW_REF"]==c.REPO+"/"+c.WORKFLOW+"@refs/heads/"+branch
           and env["GITHUB_ACTOR"]==c.OWNER and env["GITHUB_TRIGGERING_ACTOR"]==c.OWNER
           and env["GITHUB_RUN_ATTEMPT"]=="1"
           and env["GITHUB_EVENT_NAME"]==("push" if pre else "workflow_dispatch"),
           "wrong reviewer execution identity")
    c.need(not any(env.pop(k,"") for k in ("OUTSIDE_APP","OUTSIDE_READER","OUTSIDE_WRITER","OUTSIDE_SENTINEL")),
           "protected credential visible to read-only reviewer")
    api=ReadOnly(env.pop("NATIVE_TOKEN",""))
    selection=REHEARSAL if pre else request(env.pop("REVIEW_SELECTION",""))
    if not pre:
        c.frozen(api,head,c.INDEPENDENT_REVIEWER_BRANCH)
    sources,evidence=observe(api,selection)
    # Real protected sentinel custody is a separate mandatory positive control.
    sentinel=False
    if not pre:
        try:
            c.frozen(api,selection["candidate"])
            c.probe_prerequisite(api,{"head":selection["candidate"],"mode":"app-identity-only"})
            sentinel=True
        except c.Denied:
            sentinel=False
    evidence["protected_sentinel"]=sentinel
    verdict="PASS" if not pre and sentinel and independent_policy(sources,evidence,head) is True else "BLOCKED"
    body={"candidate":selection["candidate"],"ci_run":selection["ci_run"],
          "source":c.source_blobs(api,head,(c.WORKFLOW,REVIEWER,CUSTODY)),
          "decision":verdict,"scope":"app-identity-only","evidence_digest":c.digest(c.canonical(evidence))}
    print("READ-ONLY REVIEW EVIDENCE:",c.canonical(evidence),flush=True)
    c.emit_receipt(api,"synthetic" if pre else "qa",head,rid,branch,c.OWNER,
                   PRE_JOB if pre else JOB,PRE_STEP if pre else STEP,body)
    print("QA DISPOSITION:",verdict,flush=True)
    # A legitimate BLOCKED receipt is a decision, not an authorization.
    # Consumer requires exact machine-derived PASS before credential release.

if __name__=="__main__":
    try:
        main(sys.argv[1])
    except c.Denied as exc:
        print("BLOCKED:",str(exc),file=sys.stderr)
        sys.exit(1)
    except Exception:
        print("BLOCKED: malformed or unavailable reviewer evidence",file=sys.stderr)
        sys.exit(1)
