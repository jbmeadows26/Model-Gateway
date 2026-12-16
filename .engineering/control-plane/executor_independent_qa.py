"""Read-only, source-pinned independent QA execution boundary.

Engineering supplies the transport, not the independent verdict. A separate
QA policy requires explicit owner bootstrap installation and immutable enrollment.
This is automated policy independence, never separate human-account independence.
Owner inputs select evidence only; they cannot supply a verdict or code.
"""
import base64
import hashlib
import os
import pathlib
import sys

sys.path.insert(0,str(pathlib.Path(__file__).resolve().parent))
import executor_custody as c
import executor_reviewer_root as root

REVIEWER=c.INDEPENDENT_REVIEWER_PATH
CUSTODY=".engineering/control-plane/executor_custody.py"
PROBE=".engineering/control-plane/executor_provenance_probe.py"
TESTS=".engineering/control-plane/test_executor_custody.py"
PATHS=(c.WORKFLOW,CUSTODY,PROBE,TESTS)
DEV=c.DEVELOPMENT_BRANCH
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
    stale_denied=log_has(consumer,"LIVE DENY: prior independent PASS cannot authorize successor")
    return sources,{"ci_run":ci,"provenance_run":rid,
        "stale_qa_denied":stale_denied,
        "sources":{p:{k:v[k] for k in ("blob","sha256")} for p,v in sources.items()},
        "jobs":{k:{"job":v["job"],"log_sha256":c.digest(v["log"])} for k,v in checks.items()},
        "claim":sha,"denied_claim":forged_sha,"allow":list(ALLOWS),"deny":list(DENIALS),
        "persistent_replay_denied":True,"mutation_denied":True}

def independent_policy(sources,evidence,reviewer_head):
    """Bounded #002 source review; unknown revisions require fresh review.

    The four source blobs below are the exact reviewed provenance correction.
    A successful transport rehearsal alone cannot authorize credentials.
    """
    reviewed = {
        CUSTODY: ("9b6089f94be97fc477266141aabdc0833e92e663","4db4956881c2a2358d7415464db0eec14eeb2e06170eb908b46091cef9bfddff"),
        PROBE: ("87204253641b547536e8dcffc3965d1b862078eb","ec6217a89069e150f935e62d67846dcdc46dd9a3ea27890695cdff60742fae72"),
        TESTS: ("ae09ae23bde04902d64d46486517b5bdd93d0e8c","c59933b1b0ad8d1f4672dfd8096cee85da9c87929538ad09bc455a1ae0bb7fdf"),
        c.WORKFLOW: ("87f0cdc6b41a342411c393a5c89e5fdbc04331fb","f7e78debaa72db1cde0c37db13f3b2980be3989be10ce566355eedddadf038d7"),
    }
    try:
        if not c.sha40(reviewer_head) or set(sources)!=set(reviewed):
            return False
        for path,(blob,sha) in reviewed.items():
            row=sources[path]
            raw=row["source"].encode("utf-8")
            if (row["blob"],row["sha256"])!=(blob,sha):
                return False
            if hashlib.sha256(raw).hexdigest()!=sha or hashlib.sha1(
                ("blob "+str(len(raw))).encode()+bytes([0])+raw).hexdigest()!=blob:
                return False
            if evidence["sources"][path]!={"blob":blob,"sha256":sha}:
                return False
        # Reviewed producer provenance is bound to actual immutable log receipts.
        if evidence["ci_run"]!=49615533772 or evidence["provenance_run"]!=49615519528:
            return False
        if evidence["claim"]!="4b540cf850ffbbd646776ceb60896bd6e0cf455b" or evidence["denied_claim"]!="c93ceec9e624df3859fcf3119922519882543cff":
            return False
        expected_jobs={
            "executor-provenance-producer":(152796281415,"78ee1b74ba3558fff122c487bd9fe8458f524dd9f9984821c47f2cf33ee5b80a"),
            "executor-provenance-adversary":(152796282651,"fed3ae270fc4322bc9f6134ba4b425793749f1f689017dd810ae41f3381ba3ef"),
            "executor-provenance-consumer":(152796598596,"a9a380306f5be46bb240c71ad6a5d5e97d72e28709458443e38c9ce00abd48bb"),
        }
        if evidence["jobs"]!={k:{"job":j,"log_sha256":h} for k,(j,h) in expected_jobs.items()}:
            return False
        return (evidence["allow"]==list(ALLOWS) and evidence["deny"]==list(DENIALS)
                and evidence["persistent_replay_denied"] is True
                and evidence["mutation_denied"] is True
                and evidence["protected_sentinel"] is True)
    except (KeyError,TypeError,ValueError,AttributeError):
        return False


# Reviewer-first enrollment. The independent reviewer is frozen BEFORE the
# executable broker is created. Its runtime commit identity is a server-verified
# input to the exact permitted source delta, not an owner-supplied verdict.
# The successor must be the sole child of this reviewer and differ in exactly
# two files, with three exact substitutions. The real key remains absent here.
def replace_once(source,old,new):
    c.need(source.count(old)==1,"unexpected enrollment template")
    return source.replace(old,new,1)

def expected_enrollment(custody,workflow,reviewer_head):
    c.need(c.sha40(reviewer_head),"invalid frozen reviewer identity")
    return {
        CUSTODY:replace_once(custody,"INDEPENDENT_REVIEWER_HEAD = None",
                             'INDEPENDENT_REVIEWER_HEAD = "'+reviewer_head+'"'),
        c.WORKFLOW:replace_once(replace_once(workflow,
            "    if: ${{ false }} # real key prohibited until independent reviewer enrollment and acceptance",
            "    if: needs.executor-native-preflight.outputs.mode == 'app-identity-only'"),
            '          APP_PRIVATE_KEY: "" # deliberately no real credential reference',
            "          APP_PRIVATE_KEY: ${{ secrets.EG94_EXECUTOR_APP_PRIVATE_KEY }}")
    }

def tree_entries(api,head):
    commit=api.get("/git/commits/"+head)
    c.need(commit.get("sha")==head and c.sha40(commit["tree"]["sha"]),"wrong commit tree")
    tree=api.get("/git/trees/"+commit["tree"]["sha"]+"?recursive=1")
    c.need(tree.get("sha")==commit["tree"]["sha"] and tree.get("truncated") is False,
           "incomplete exact candidate tree")
    result={}
    for entry in tree["tree"]:
        path=entry["path"];typ=entry["type"];mode=entry["mode"]
        c.need(type(path) is str and path and path not in result and typ in {"blob","tree","commit"}
               and c.sha40(entry["sha"]),"invalid tree entry")
        # Preserve directory topology, but directory hashes necessarily change
        # when an allowed descendant changes.
        result[path]=(typ,mode,None if typ=="tree" else entry["sha"])
    return commit,result

def exact_enrollment_tree(reviewed,successor):
    c.need(set(reviewed)==set(successor),"unexpected candidate path")
    changed={p for p in reviewed if reviewed[p]!=successor[p]}
    c.need(changed=={CUSTODY,c.WORKFLOW},"unexpected enrollment file delta")
    for path in changed:
        c.need(reviewed[path][:2]==successor[path][:2]==("blob","100644"),
               "enrollment file type/mode changed")

def verify_enrollment_delta(api,candidate,reviewer_head):
    c.need(candidate!=reviewer_head,"reviewer cannot authorize itself")
    c.frozen(api,reviewer_head,c.INDEPENDENT_REVIEWER_BRANCH)
    c.frozen(api,candidate)
    _,reviewed=tree_entries(api,reviewer_head)
    commit,successor=tree_entries(api,candidate)
    c.need([p["sha"] for p in commit["parents"]]==[reviewer_head],
           "successor is not the sole child of frozen reviewer")
    exact_enrollment_tree(reviewed,successor)
    expected=expected_enrollment(source_data(api,reviewer_head,CUSTODY)["source"],
                                 source_data(api,reviewer_head,c.WORKFLOW)["source"],reviewer_head)
    proof={}
    for path,value in expected.items():
        observed=source_data(api,candidate,path)
        c.need(observed["source"]==value and observed["blob"]==successor[path][2],
               "unexpected enrollment source bytes")
        proof[path]={"blob":observed["blob"],"sha256":observed["sha256"]}
    return proof

def select_successor(api,reviewer_head):
    # No JSON entry on mobile and no variable can choose a reviewer or a verdict.
    ref=api.get("/git/ref/heads/"+c.BRANCH)
    c.need(ref.get("object",{}).get("type")=="commit","successor branch not a commit")
    candidate=ref["object"]["sha"]
    c.need(c.sha40(candidate),"invalid successor candidate")
    delta=verify_enrollment_delta(api,candidate,reviewer_head)
    ci=c.security_evidence(api,candidate)
    query=c.urllib.parse.urlencode({"head_sha":candidate,"event":"push","status":"success","per_page":10})
    runs=api.get("/actions/workflows/eg94-github-supervisor.yml/runs?"+query)
    valid=[r for r in runs["workflow_runs"] if r.get("run_attempt")==1
           and r.get("head_sha")==candidate and r.get("head_branch")==DEV]
    c.need(len(valid)==1 and c.pos(valid[0]["id"]),"exact fresh provenance run unavailable")
    return {"candidate":candidate,"ci_run":ci,"provenance_run":valid[0]["id"]},delta

def enrollment_evidence_policy(sources,evidence,delta):
    # observe() authenticates every fresh job, claim, and denial; delta() has
    # checked the entire candidate tree against frozen independently reviewed
    # source. Do not allow previous CI, old verdicts, or a synthetic sentinel.
    try:
        return (set(delta)=={CUSTODY,c.WORKFLOW}
                and all(evidence["sources"][path]==value for path,value in delta.items())
                and set(sources)==set(PATHS)
                and evidence["ci_run"] not in {49615533772,49705125414}
                and evidence["provenance_run"] not in {49615519528,49705118600}
                and evidence["allow"]==list(ALLOWS) and evidence["deny"]==list(DENIALS)
                and evidence["stale_qa_denied"] is True
                and evidence["persistent_replay_denied"] is True
                and evidence["mutation_denied"] is True
                and evidence["protected_sentinel"] is True)
    except (KeyError,TypeError,ValueError):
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
    delta={}
    installation=None
    if pre:
        selection=REHEARSAL
    else:
        run=api.get("/actions/runs/"+str(rid))
        c.verify_run(run,head,c.INDEPENDENT_REVIEWER_BRANCH,"workflow_dispatch",c.WORKFLOW,c.OWNER)
        installation=root.verify(api,head,int(env.get("EG94_REVIEWER_ENROLLMENT_COMMENT","0")),
                                 before=run["created_at"])
        selection,delta=select_successor(api,head)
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
    evidence["reviewer_installation"]=installation
    evidence["protected_sentinel"]=sentinel
    evidence["exact_enrollment_delta"]=delta
    verdict="PASS" if not pre and sentinel and enrollment_evidence_policy(sources,evidence,delta) is True else "BLOCKED"
    body={"candidate":selection["candidate"],"ci_run":selection["ci_run"],
          "source":c.source_blobs(api,head,(c.WORKFLOW,REVIEWER,CUSTODY,
                 ".engineering/control-plane/executor_reviewer_root.py")),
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
