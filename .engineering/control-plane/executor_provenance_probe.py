"""Live GitHub-authenticated synthetic evidence exercise, not #002 acceptance.
No protected credential, state store, model, or release authority."""
import os
import pathlib
import sys
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parent))
import executor_custody as c

PRODUCER="executor-provenance-producer"
STEP="Produce synthetic provenance evidence"
ADVERSARY="executor-provenance-adversary"
ATTACK_STEP="Produce unrelated lookalike receipt"
BRANCH="engineering/control-plane"
PATH=".engineering/control-plane/executor_custody.py"

def check(ok, label):
    c.need(ok,label)
    print("LIVE PASS:",label)

def denied(fn,label):
    try:
        fn()
    except c.Denied:
        print("LIVE DENY:",label)
        return
    raise c.Denied("unexpectedly accepted: "+label)

def main(mode):
    head=os.environ["GITHUB_SHA"]
    run=int(os.environ["GITHUB_RUN_ID"])
    actor=os.environ["GITHUB_ACTOR"]
    c.need(os.environ["GITHUB_REPOSITORY"]==c.REPO and os.environ["GITHUB_REF"]=="refs/heads/"+BRANCH
           and os.environ["GITHUB_EVENT_NAME"]=="push" and os.environ["GITHUB_RUN_ATTEMPT"]=="1",
           "wrong synthetic execution context")
    c.need(not any(os.environ.pop(k,"") for k in ("APP_KEY","READER","SENTINEL")),"credential isolation violated")
    api=c.API(os.environ.pop("NATIVE_TOKEN"))
    body={"candidate":head,"scope":"synthetic-only","decision":"PROVENANCE_TEST",
          "source":c.source_blobs(api,head,(PATH,c.WORKFLOW))}
    a={"mode":"provenance-test","head":head}
    if mode in ("producer","adversary"):
        name,step=(PRODUCER,STEP) if mode=="producer" else (ADVERSARY,ATTACK_STEP)
        c.emit_receipt(api,"synthetic",head,run,BRANCH,actor,name,step,body)
        if mode=="producer":
            # Real immutable synthetic claim, never a sentinel or App authorization.
            original=c.create_claim(api,a,"request",run,run)
            c.negative_claim_controls(api,a,original)
            denied(lambda:c.create_claim(api,a,"request",run,run),"persistent duplicate claim rejected")
        else:
            # Mimic a valid structural record from an unrelated producer. No
            # authenticated creator receipt from the authorized job can exist.
            value=c.record(a,"native-dispatch",run,run,123)
            base=api.get("/git/commits/"+head)
            _,obj=api.call("POST",c.PREFIX+"/git/commits",
                           {"message":c.canonical(value),"tree":base["tree"]["sha"],
                            "parents":[head]},(201,))
            c.need(c.sha40(obj["sha"]),"invalid synthetic claim commit")
            api.call("POST",c.PREFIX+"/git/refs",
                     {"ref":"refs/heads/"+c.claim_name(a,"native-dispatch"),"sha":obj["sha"]},(201,))
            c.emit_receipt(api,"claim",head,run,BRANCH,actor,name,step,
                           {"record":value,"sha":obj["sha"]})
        return
    if mode!="consumer":
        raise c.Denied("unknown synthetic mode")
    def require(data=body,expected_head=head,run_id=run,name=PRODUCER,step=STEP,expected_actor=actor):
        return c.require_receipt(api,"synthetic",expected_head,run_id,BRANCH,expected_actor,name,step,data)
    good=require()
    check(c.pos(good),"actual exact producer job and log receipt authenticated")
    record,sha=c.read_claim(api,a,"request")
    check(record==c.record(a,"request",run,run) and c.sha40(sha),"actual immutable claim origin authenticated")
    forged,_=c.read_claim(api,a,"native-dispatch",creation_readback=True)
    check(forged==c.record(a,"native-dispatch",run,run,123),"forged claim structurally valid on actual GitHub ref")
    denied(lambda:c.read_claim(api,a,"native-dispatch"),"actual unrelated-job claim rejected despite immutable valid structure")
    denied(lambda:require(name="executor-authorize"),"skipped authorization job")
    denied(lambda:require(step="unrelated step"),"wrong producer step")
    denied(lambda:require(name=ADVERSARY),"lookalike from unrelated job")
    denied(lambda:require(expected_head="0"*40),"modified candidate or source")
    denied(lambda:require(data=dict(body,decision="PASS")),"fabricated QA verdict")
    denied(lambda:require(data=dict(body,source={})), "forged reviewer source")
    denied(lambda:require(run_id=49611355941),"genuine unrelated historical run")
    denied(lambda:require(data=dict(body,child=123)),"forged dispatch/child receipt")
    denied(lambda:require(expected_actor=c.BOT if actor!=c.BOT else c.OWNER),"shared bot or owner impersonation")
    denied(lambda:c.authorization(c.canonical({"version":1,"mode":"app-identity-only",
                    "head":head,"qa_comment":7757316735}),head,0),
           "owner-authored QA cannot enroll reviewer")
    # The old PASS is genuine, but it is not a verdict for this candidate.
    # Require the precise foreign-run denial, not an unrelated schema error.
    stale={"mode":"app-identity-only","head":head,"ci_run":49615533772,
           "qa_run":49704133432,"qa_job":153108461257,
           "qa_digest":"8eee5e1fe2324ec010f57c3588a868ec713a25f884bc06dd7f396736b9113c26",
           "owner_comment":7757316735,"owner_sha256":"0"*64}
    try:
        c.verify_review_records(api,stale)
    except c.Denied as exc:
        c.need(str(exc)=="foreign or replayed workflow run","stale QA rejected for unexpected reason")
        print("LIVE DENY: prior independent PASS cannot authorize successor")
    else:
        raise c.Denied("prior independent PASS accepted for successor")
    # This deliberately does not claim protected sentinel, separate independent
    # reviewer acceptance, or actual App credential custody.
    print("SYNTHETIC PROVENANCE CONTROLS COMPLETE; REAL APP AUTHORIZATION BLOCKED")
if __name__=="__main__":
    try:
        main(sys.argv[1])
    except c.Denied as exc:
        print("BLOCKED:",str(exc),file=sys.stderr)
        sys.exit(1)
    except Exception:
        print("BLOCKED: malformed or unavailable authenticated evidence",file=sys.stderr)
        sys.exit(1)
