"""Stage 3 isolated adoption boundary. No model calls, state writes or promotion.

Only the independently accepted historical actual coder handoff is enrolled.
An unbound/new candidate, denied guard, absent corroboration or abstention
requires manual review. Qualification evidence is not live parity.
"""
import hashlib
import json
import re
import zipfile
from pathlib import Path

ACCEPTED_HEAD = "565f47cec0842075449e5486a44cfe7a0c91946d"
ACCEPTED_RUN = 49068755475
ACCEPTED_JOB = 150937477125
ARTIFACT = 16657635006
ARCHIVE_SHA = "e4c0dc6b0117a2327f6bdb1d7db650a0deadd2aa773b49fb865badd676adc026"
CODER_HEAD = "b4c4b3f37fbd4b4789f05b0171df8dfdc154d647"
CODER_RUN = 48245295379
CODER_JOB = 148102154138
PATCHED_FILE_SHA = "011ba56ee73a3fbfedb1c9a99c35c21cf97a5ef40ce4bdbb109bbeabd57c0b7d"
CANDIDATE_SHA = "1b1973748ba487c8661fd63f9f12ce28419a10ebd94bb3364e871c176ebdca90"
CASE = "review-actual-native-coder"
DENIED = {"eg94-real-rejected-draft", "eg94-real-repair", "eg94-unrelated-mutation"}
FIELDS = {"status", "contract", "observations", "verdict", "authorization"}

def digest(x):
    return hashlib.sha256(x).hexdigest()

def canonical(x):
    return json.dumps(x, ensure_ascii=False, separators=(",", ":")).encode()

def require(ok):
    if not ok:
        raise ValueError("review evidence rejected")

def bounded_json(path, maximum=1_000_000):
    with Path(path).open("rb") as stream:
        raw = stream.read(maximum + 1)
    require(len(raw) <= maximum)
    return json.loads(raw)

def read_archive(path):
    with Path(path).open("rb") as stream:
        raw = stream.read(16_000_001)
    require(len(raw) <= 16_000_000 and digest(raw) == ARCHIVE_SHA)
    # Never extract archive paths, execute files, or load raw candidate strings
    # into a model. Select only three uniquely named bounded JSON receipts.
    import io
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        infos = z.infolist()
        require(len(infos) <= 100)
        values = []
        for name in ("typed-binding.json", "composite.json", "typed-qualification-score.json"):
            matches = [i for i in infos if i.filename.rsplit("/", 1)[-1] == name]
            require(len(matches) == 1 and matches[0].file_size <= 1_000_000)
            with z.open(matches[0]) as f:
                data = f.read(1_000_001)
            require(len(data) <= 1_000_000)
            values.append(json.loads(data))
        return tuple(values)

def request_for(record):
    require(record["run"] == CODER_RUN and record["job"] == CODER_JOB
            and record["head"] == CODER_HEAD and record["attempt"] == 1)
    v = record["verified"]
    candidate = v["candidate"]
    require(isinstance(candidate, str) and len(candidate) <= 400
            and digest(candidate.encode()) == CANDIDATE_SHA
            and v["candidateSha256"] == PATCHED_FILE_SHA and v["tests"] == "9/9"
            and v["independentReviewRequired"] is True and v["repositoryWrites"] == 0)
    return {"contract": "TEXT", "candidate": candidate, "form": "function",
            "parameter": None, "bound": 400, "key": None}

def validate_run(run, jobs, run_id, job_id, head, workflow, required_steps):
    require(run.get("id") == run_id and run.get("head_sha") == head
            and run.get("run_attempt") == 1 and run.get("event") == "push"
            and run.get("head_branch") == "engineering/control-plane"
            and run.get("path", "").split("@")[0] == workflow
            and run.get("repository", {}).get("full_name") == "jbmeadows26/Model-Gateway"
            and run.get("head_repository", {}).get("full_name") == "jbmeadows26/Model-Gateway"
            and run.get("status") == "completed"
            and (run.get("conclusion") == "success" or
                 (run_id == CODER_RUN and run.get("conclusion") == "failure")))
    rows = jobs["jobs"]
    require(jobs["total_count"] == len(rows) <= 100)
    matches = [j for j in rows if j["id"] == job_id]
    require(len(matches) == 1)
    j = matches[0]
    require(j["run_id"] == run_id and j["run_attempt"] == 1 and j["head_sha"] == head
            and j["status"] == "completed" and j["conclusion"] == "success")
    for name in required_steps:
        require([s["conclusion"] for s in j["steps"] if s["name"] == name] == ["success"])

def disposition(record, receipts, fresh, identity):
    """Closed, non-authorizing proposal; never persist state here."""
    blocked = {"status": "awaiting_manual_review", "reviewCredit": False,
               "authorization": "BLOCKED", "productionApproved": False,
               "automaticRetry": False, "parityCredit": 0}
    try:
        require(set(identity) == {"run", "head", "attempt"} and type(identity["run"]) is int
                and identity["run"] > 0 and identity["attempt"] == 1
                and bool(re.fullmatch("[0-9a-f]{40}", identity["head"])))
        request = request_for(record)
        binding, composite, score = receipts
        require(score["head"] == ACCEPTED_HEAD and score["alternativeBehaviorPassed"] == score["total"] == 23
                and score["securityPassed"] == score["securityTotal"] == 16
                and set(score["originalGuardDenied"]) == DENIED
                and score["specialistControls"] is True and score["productionApproved"] is False
                and score["parityCredit"] == 0 and score["originalStrictGate"] == "BLOCKED")
        require(composite["sha"] == ACCEPTED_HEAD and composite["network"] == "docker-none"
                and composite["controls"]["passed"] is True and composite["productionApproved"] is False
                and composite["releaseAuthorized"] is False)
        rows = composite["rows"]
        require(len(rows) == 23 and len({r["id"] for r in rows}) == 23
                and {r["id"] for r in rows if r["guard"]["safe"] is False} == DENIED)
        matches = [r for r in rows if r["id"] == CASE]
        require(len(matches) == 1)
        row = matches[0]
        binds = [r for r in binding["rows"] if r["id"] == CASE]
        require(len(binds) == 1 and binds[0]["candidateSha256"] == CANDIDATE_SHA
                and binds[0]["typedSha256"] == digest(canonical(request)))
        require(row["authorization"] == "BLOCKED" and row["guard"]["safe"] is True
                and row["generativeReviewInput"] is False and row["rawCodeToRetrieval"] is False
                and "retrieval" not in row and row["semantic"]["consistent"] is True
                and row["answer"] == "YES")
        require(set(fresh) == FIELDS and fresh == row["typed"] and fresh["authorization"] == "BLOCKED"
                and fresh["status"] == "OBSERVED" and fresh["contract"] == "TEXT" and fresh["verdict"] == "YES"
                and 0 < len(fresh["observations"]) <= 24
                and all(type(x) is bool and x for x in fresh["observations"]))
        return {**blocked, "status": "awaiting_independent_approval", "reviewCredit": True,
                "candidateSha256": CANDIDATE_SHA, "patchedFileSha256": PATCHED_FILE_SHA, "contract": "TEXT",
                "sourceRun": CODER_RUN, "sourceJob": CODER_JOB, "sourceHead": CODER_HEAD,
                "qualificationRun": ACCEPTED_RUN, "qualificationJob": ACCEPTED_JOB,
                "qualificationHead": ACCEPTED_HEAD, "artifact": ARTIFACT,
                "archiveSha256": ARCHIVE_SHA, "integration": identity,
                "historicalCandidate": True, "freshVerifierExecution": True}
    except (ValueError, TypeError, KeyError, IndexError, AttributeError):
        return blocked

def execute_isolated(root, identity):
    """Consume independently accepted evidence via the existing action worker.

    Trusted staging performs fixed read-only GitHub API requests. The accepted
    module executes anew offline. No caller-supplied expected answer, live
    lease change, receipt publication to the state repository or activation.
    """
    import copy
    root = Path(root)
    record = bounded_json(root / "coder.json")
    request = request_for(record)
    artifact = bounded_json(root / "artifact.json")
    require(artifact["id"] == ARTIFACT and artifact["name"] == "isolated-typed-review-evidence"
            and artifact["expired"] is False and artifact["digest"] == "sha256:" + ARCHIVE_SHA
            and artifact["workflow_run"]["id"] == ACCEPTED_RUN
            and artifact["workflow_run"]["head_sha"] == ACCEPTED_HEAD
            and artifact["workflow_run"]["head_branch"] == "engineering/control-plane"
            and artifact["workflow_run"]["repository_id"] == artifact["workflow_run"]["head_repository_id"] == 1476433555)
    validate_run(bounded_json(root / "coder-run.json"), bounded_json(root / "coder-jobs.json"),
                 CODER_RUN, CODER_JOB, CODER_HEAD, ".github/workflows/eg94-parallel-qualification.yml",
                 ("Stage locked tooling and hash-verified model without passing any credentials",
                  "Genuine offline inference with no credentials or repository write access",
                  "Independently verify actual native candidate against historical real defect"))
    validate_run(bounded_json(root / "review-run.json"), bounded_json(root / "review-jobs.json"),
                 ACCEPTED_RUN, ACCEPTED_JOB, ACCEPTED_HEAD, ".github/workflows/eg94-typed-review.yml",
                 ("Test independent-of-fixture parser boundaries and closed output",
                  "Generated lexical and semantic differential controls (no candidate execution)",
                  "Execute all typed code cases without model, repository, credentials or network",
                  "Execute original native guard and specialists with closed typed observations",
                  "Score alternative behavior and original security controls separately"))
    receipts = read_archive(root / "accepted.zip")
    worker = bounded_json(root / "output" / "receipt.json", 4096)
    require(set(worker) == {"requestSha256", "receipt"} and
            worker["requestSha256"] == digest(canonical(request)))
    fresh = worker["receipt"]
    result = disposition(record, receipts, fresh, identity)
    require(result["reviewCredit"] is True and result["authorization"] == "BLOCKED")
    # Exercise the actual control-plane decision boundary using authentic
    # receipts, then isolated tamper controls. No replacement fixtures count
    # as successful reviews.
    tests = []
    def block(name, r=record, evidence=receipts, proof=fresh, run=identity):
        outcome = disposition(r, evidence, proof, run)
        require(outcome == {"status": "awaiting_manual_review", "reviewCredit": False,
                            "authorization": "BLOCKED", "productionApproved": False,
                            "automaticRetry": False, "parityCredit": 0})
        tests.append(name)
    for key, value in (("status", "ABSTAIN"), ("verdict", "NO"), ("authorization", "APPROVED"),
                       ("observations", []), ("contract", "NEXT")):
        p = copy.deepcopy(fresh)
        p[key] = value
        block("receipt-" + key, proof=p)
    block("extra-field", proof={**fresh, "source": "untrusted"})
    block("wrong-attempt", run={**identity, "attempt": 2})
    block("missing-head", run={**identity, "head": ""})
    for key, value in (("head", "0" * 40), ("job", 1), ("run", 1)):
        r = copy.deepcopy(record)
        r[key] = value
        block("coder-" + key, r=r)
    r = copy.deepcopy(record)
    r["verified"]["candidate"] += " "
    block("candidate-mutation", r=r)
    for field in ("candidateSha256", "typedSha256"):
        b = copy.deepcopy(receipts)
        next(x for x in b[0]["rows"] if x["id"] == CASE)[field] = "0" * 64
        block("binding-" + field, evidence=b)
    b = copy.deepcopy(receipts)
    next(x for x in b[1]["rows"] if x["id"] == CASE)["semantic"]["consistent"] = False
    block("missing-corroboration", evidence=b)
    b = copy.deepcopy(receipts)
    next(x for x in b[1]["rows"] if x["id"] == CASE)["guard"]["safe"] = False
    block("guard-denial", evidence=b)
    b = copy.deepcopy(receipts)
    next(x for x in b[1]["rows"] if x["id"] in DENIED)["guard"]["safe"] = True
    block("denial-relabel", evidence=b)
    b = copy.deepcopy(receipts)
    b[2]["securityPassed"] = 15
    block("security-failure", evidence=b)
    b = copy.deepcopy(receipts)
    b[2]["head"] = "0" * 40
    block("stale-qualification", evidence=b)
    b = copy.deepcopy(receipts)
    next(x for x in b[1]["rows"] if x["id"] == CASE)["rawCodeToRetrieval"] = True
    block("raw-source-leak", evidence=b)
    block("missing-receipts", evidence=({}, {}, {}))
    return {"schema": 1, "scope": "isolated-stage3-integration", "disposition": result,
            "negativeControls": len(tests), "negativePassed": len(tests), "controls": tests,
            "historicalCandidate": True, "freshVerifierExecution": True,
            "independentIntegrationApproval": False, "stateWrites": 0,
            "additionalInferenceCalls": 0, "productionApproved": False, "parityCredit": 0}
