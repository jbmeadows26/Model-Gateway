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
REPO = "jbmeadows26/Model-Gateway"
REPO_ID = 1476433555
WORKFLOW = ".github/workflows/eg94-parallel-qualification.yml"
BRANCH = "engineering/control-plane"
PRODUCER = "typed-review-integration"
CONSUMER = "typed-review-integration-authenticate"
VERIFIER_BLOB = "606a5868b30063de00e4a71dd0cc41f9e5805584"
ASSIGNMENT = "PR95-7684521971"
PRODUCER_STEPS = ("Stage trusted typed contract and execution challenge",
                  "Execute accepted verifier anew against actual recorded coder candidate offline",
                  "Issue execution-bound receipt from trusted runner",
                  "Upload immutable producer receipt")
ARTIFACT_NAME = "typed-integration-producer-v2"
IDENTITY_KEYS = {"repository", "workflow", "run", "head", "job", "attempt"}
ENVELOPE_KEYS = {"schema", "identity", "assignment", "assignmentSha256", "candidateSha256",
                 "contractSha256", "requestSha256", "verifierBlob", "challenge", "outputSha256"}
BLOCKED = {"status": "awaiting_manual_review", "reviewCredit": False,
           "authorization": "BLOCKED", "productionApproved": False,
           "automaticRetry": False, "parityCredit": 0}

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

def strict_int(x):
    return type(x) is int and x > 0

def valid_identity(identity):
    return (type(identity) is dict and set(identity) == IDENTITY_KEYS
            and identity["repository"] == REPO and identity["workflow"] == WORKFLOW
            and strict_int(identity["run"]) and strict_int(identity["job"])
            and type(identity["attempt"]) is int and identity["attempt"] == 1
            and type(identity["head"]) is str
            and re.fullmatch("[0-9a-f]{40}", identity["head"]) is not None)

def same_identity(actual, expected):
    return valid_identity(actual) and valid_identity(expected) and actual == expected

def current_identity(run, jobs, expected_run, expected_head, *, completed):
    # These metadata are retrieved by the trusted runner from fixed GitHub API
    # endpoints, never from candidate input or the producer artifact.
    require(strict_int(expected_run) and type(expected_head) is str
            and re.fullmatch("[0-9a-f]{40}", expected_head) is not None)
    require(type(run["id"]) is int and run["id"] == expected_run
            and run["head_sha"] == expected_head
            and type(run["run_attempt"]) is int and run["run_attempt"] == 1
            and run["event"] == "push" and run["head_branch"] == BRANCH
            and run["path"].split("@")[0] == WORKFLOW
            and run["repository"]["full_name"] == run["head_repository"]["full_name"] == REPO
            and run["repository"]["id"] == run["head_repository"]["id"] == REPO_ID
            and run["status"] == "in_progress")
    rows = jobs["jobs"]
    require(type(jobs["total_count"]) is int and 0 < len(rows) == jobs["total_count"] <= 100
            and all(strict_int(j["id"]) and type(j["run_id"]) is int
                    and j["run_id"] == expected_run and type(j["run_attempt"]) is int
                    and j["run_attempt"] == 1 and j["head_sha"] == expected_head for j in rows)
            and len({j["id"] for j in rows}) == len(rows))
    matches = [j for j in rows if j["name"] == PRODUCER]
    require(len(matches) == 1)
    producer = matches[0]
    if completed:
        require(producer["status"] == "completed" and producer["conclusion"] == "success")
        for step in PRODUCER_STEPS:
            require([s["conclusion"] for s in producer["steps"] if s["name"] == step] == ["success"])
        consumers = [j for j in rows if j["name"] == CONSUMER]
        require(len(consumers) == 1 and consumers[0]["status"] == "in_progress")
    else:
        require(producer["status"] == "in_progress")
    identity = {"repository": REPO, "workflow": WORKFLOW, "run": expected_run,
                "head": expected_head, "job": producer["id"], "attempt": 1}
    require(valid_identity(identity))
    return identity

def assignment_hash(request):
    return digest(canonical({"assignment": ASSIGNMENT, "sourceRun": CODER_RUN,
                             "sourceJob": CODER_JOB, "sourceHead": CODER_HEAD,
                             "candidateSha256": CANDIDATE_SHA, "patchedFileSha256": PATCHED_FILE_SHA,
                             "contractSha256": contract_hash(request)}))

def contract_hash(request):
    return digest(canonical({k: v for k, v in request.items() if k != "candidate"}))

def make_envelope(identity, request, challenge, raw):
    require(valid_identity(identity) and type(challenge) is str
            and re.fullmatch("[0-9a-f]{64}", challenge) is not None)
    require(type(raw) is bytes and 0 < len(raw) <= 4096)
    worker = json.loads(raw)
    require(set(worker) == {"requestSha256", "challenge", "receipt"}
            and worker["requestSha256"] == digest(canonical(request))
            and worker["challenge"] == challenge)
    return {"schema": 2, "identity": identity, "assignment": ASSIGNMENT,
            "assignmentSha256": assignment_hash(request), "candidateSha256": CANDIDATE_SHA,
            "contractSha256": contract_hash(request), "requestSha256": digest(canonical(request)),
            "verifierBlob": VERIFIER_BLOB, "challenge": challenge, "outputSha256": digest(raw)}

def authenticate_archive(raw_zip, artifact, listing, expected_id, expected_digest, identity):
    # Artifact ID and digest originate from the trusted upload action's job
    # outputs, then are checked against a separate authenticated GitHub read.
    require(valid_identity(identity) and strict_int(expected_id)
            and type(expected_digest) is str and re.fullmatch("[0-9a-f]{64}", expected_digest))
    require(type(raw_zip) is bytes and 0 < len(raw_zip) <= 16_000_000
            and digest(raw_zip) == expected_digest)
    require(type(artifact["id"]) is int and artifact["id"] == expected_id
            and artifact["name"] == ARTIFACT_NAME and artifact["expired"] is False
            and artifact["digest"] == "sha256:" + expected_digest)
    w = artifact["workflow_run"]
    require(type(w["id"]) is int and w["id"] == identity["run"]
            and w["head_sha"] == identity["head"] and w["head_branch"] == BRANCH
            and w["repository_id"] == w["head_repository_id"] == REPO_ID)
    listed = listing["artifacts"]
    require(type(listing["total_count"]) is int and len(listed) == listing["total_count"] <= 100)
    matches = [a for a in listed if a["name"] == ARTIFACT_NAME]
    require(len(matches) == 1 and matches[0]["id"] == expected_id
            and matches[0]["digest"] == artifact["digest"] and matches[0]["expired"] is False)
    import io
    with zipfile.ZipFile(io.BytesIO(raw_zip)) as z:
        entries = z.infolist()
        names = {"envelope.json", "receipt.json", "staging.json"}
        require(len(entries) == len(names) and {i.filename for i in entries} == names
                and all(not i.is_dir() and 0 < i.file_size <= 4096 for i in entries))
        parts = {i.filename: z.read(i) for i in entries}
    return json.loads(parts["envelope.json"]), parts["receipt.json"], json.loads(parts["staging.json"])

def verify_envelope(envelope, raw, staging, identity, request, challenge):
    require(type(envelope) is dict and set(envelope) == ENVELOPE_KEYS
            and type(envelope["schema"]) is int and envelope["schema"] == 2
            and same_identity(envelope["identity"], identity)
            and envelope == make_envelope(identity, request, challenge, raw)
            and type(staging) is dict and set(staging) == {"identity", "challenge", "verifierBlob", "requestSha256"}
            and same_identity(staging["identity"], identity)
            and staging["challenge"] == challenge and staging["verifierBlob"] == VERIFIER_BLOB
            and staging["requestSha256"] == digest(canonical(request)))
    return json.loads(raw)["receipt"]

def disposition(record, receipts, fresh, identity, *, authenticated_identity=None):
    """Closed, non-authorizing proposal; never persist state here."""
    blocked = dict(BLOCKED)
    try:
        require(same_identity(identity, authenticated_identity))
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

def execute_isolated(root, expected_run, expected_head, artifact_id, artifact_digest, challenge):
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
    current_run = bounded_json(root / "integration-run.json")
    current_jobs = bounded_json(root / "integration-jobs.json")
    identity = current_identity(current_run, current_jobs, expected_run, expected_head, completed=True)
    with (root / "producer.zip").open("rb") as f:
        raw_zip = f.read(16_000_001)
    producer_artifact = bounded_json(root / "producer-artifact.json")
    listing = bounded_json(root / "producer-artifacts.json")
    envelope, raw, staging = authenticate_archive(raw_zip, producer_artifact, listing,
                                                   artifact_id, artifact_digest, identity)
    fresh = verify_envelope(envelope, raw, staging, identity, request, challenge)
    result = disposition(record, receipts, fresh, identity, authenticated_identity=identity)
    require(result["reviewCredit"] is True and result["authorization"] == "BLOCKED")
    # Exercise the actual control-plane decision boundary using authentic
    # receipts, then isolated tamper controls. No replacement fixtures count
    # as successful reviews.
    tests = []
    def block(name, r=record, evidence=receipts, proof=fresh, run=identity):
        outcome = disposition(r, evidence, proof, run, authenticated_identity=identity)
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
    # The original 21 controls remain; exercise the actual new identity,
    # envelope and authenticated artifact boundaries, not a copied predicate.
    for field, value in (("run", 1), ("head", "0"*40), ("job", 1),
                         ("attempt", True), ("attempt", 1.0), ("repository", "foreign/repo"),
                         ("workflow", ".github/workflows/foreign.yml")):
        block("identity-" + field + "-" + type(value).__name__, run={**identity, field: value})
    require(disposition(record, receipts, fresh, identity) == BLOCKED)
    tests.append("no-authenticated-identity")
    def reject(name, fn):
        try:
            fn()
        except (ValueError, KeyError, TypeError, AttributeError, zipfile.BadZipFile):
            tests.append(name)
            return
        raise ValueError("tamper control did not fail closed: " + name)
    for field, value in (("run", 1), ("head", "0"*40), ("job", 1), ("attempt", True), ("attempt", 1.0)):
        e = copy.deepcopy(envelope)
        e["identity"][field] = value
        reject("envelope-identity-" + field + "-" + type(value).__name__,
               lambda: verify_envelope(e, raw, staging, identity, request, challenge))
    for field in ("assignmentSha256", "candidateSha256", "contractSha256", "requestSha256",
                  "outputSha256", "verifierBlob", "challenge"):
        e = {**envelope, field: "0"*64}
        reject("envelope-" + field, lambda: verify_envelope(e, raw, staging, identity, request, challenge))
    reject("old-challenge", lambda: verify_envelope(envelope, raw, staging, identity, request, "0"*64))
    reject("raw-receipt-mutation", lambda: verify_envelope(envelope, raw+b" ", staging, identity, request, challenge))
    reject("staging-relabel", lambda: verify_envelope(envelope, raw, {**staging, "identity": {**identity, "job": 1}}, identity, request, challenge))
    reject("archive-mutation", lambda: authenticate_archive(raw_zip+b" ", producer_artifact, listing, artifact_id, artifact_digest, identity))
    reject("artifact-id", lambda: authenticate_archive(raw_zip, producer_artifact, listing, 1, artifact_digest, identity))
    a = copy.deepcopy(producer_artifact)
    a["workflow_run"]["id"] = 1
    reject("foreign-artifact", lambda: authenticate_archive(raw_zip, a, listing, artifact_id, artifact_digest, identity))
    a = {**producer_artifact, "expired": True}
    reject("expired-artifact", lambda: authenticate_archive(raw_zip, a, listing, artifact_id, artifact_digest, identity))
    reject("duplicate-artifact", lambda: authenticate_archive(raw_zip, producer_artifact,
           {"total_count": 2, "artifacts": [producer_artifact, producer_artifact]}, artifact_id, artifact_digest, identity))
    for field, value in (("run_attempt", True), ("run_attempt", 1.0), ("head_sha", "0"*40), ("event", "workflow_dispatch")):
        r = {**current_run, field: value}
        reject("api-run-" + field + "-" + type(value).__name__,
               lambda: current_identity(r, current_jobs, expected_run, expected_head, completed=True))
    j = copy.deepcopy(current_jobs)
    next(x for x in j["jobs"] if x["name"] == PRODUCER)["conclusion"] = "failure"
    reject("producer-failed", lambda: current_identity(current_run, j, expected_run, expected_head, completed=True))
    return {"schema": 2, "scope": "isolated-stage3-integration", "disposition": result,
            "producerArtifact": artifact_id, "producerArchiveSha256": artifact_digest,
            "producerIdentity": identity, "executionReceiptSha256": envelope["outputSha256"],
            "provenanceAuthenticated": True, "persistentReplayLedger": False,
            "negativeControls": len(tests), "negativePassed": len(tests), "controls": tests,
            "historicalCandidate": True, "freshVerifierExecution": True,
            "independentIntegrationApproval": False, "stateWrites": 0,
            "additionalInferenceCalls": 0, "productionApproved": False, "parityCredit": 0}
