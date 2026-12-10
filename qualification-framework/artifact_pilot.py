"""Read-only artifact validation. Never grants model or production approval."""
import hashlib, io, json, math, os, re, urllib.request, urllib.error, zipfile
from datetime import datetime
from pathlib import Path

HEAD = "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0"
RUN = 48020494549
REPO = "jbmeadows26/Model-Gateway"
MODEL = "Xenova/bge-small-en-v1.5"
REVISION = "ea104dacec62c0de699686887e3f920caeb4f3e3"
ENGINES = ("chromium", "webkit", "firefox")
CASES = {"medical": 0, "software": 1, "gardening": 2}
STEP = "Stage pinned model and run actual offline retrieval"
LIMIT = 1024 * 1024
BGE = dict(candidate="bge-private-retrieval", run=RUN, model=MODEL, revision=REVISION,
           step=STEP, cases=CASES, dimensions=384)

def require(condition, reason):
    if not condition:
        raise ValueError(reason)

def unique_json(raw):
    def pairs(items):
        result = {}
        for k, v in items:
            require(k not in result, "duplicate JSON key")
            result[k] = v
        return result
    def invalid_constant(_):
        raise ValueError("nonfinite JSON")
    return json.loads(raw, object_pairs_hook=pairs, parse_constant=invalid_constant)

def complete(page, key):
    rows = page[key]
    require(isinstance(rows, list) and type(page["total_count"]) is int
            and page["total_count"] == len(rows) <= 100, "incomplete list")
    return rows

def select(rows, name):
    found = [r for r in rows if r.get("name") == name]
    require(len(found) == 1, "missing or ambiguous record")
    return found[0]

def validate_run(run, jobs, contract=None):
    contract = contract or BGE
    run_id, candidate, step_name = contract["run"], contract["candidate"], contract["step"]
    attempt = contract.get("attempt", 1)
    require(run.get("id") == run_id and run.get("head_sha") == HEAD
            and run.get("run_attempt") == attempt and run.get("event") == "pull_request"
            and run.get("path") == ".github/workflows/" + candidate + ".yml"
            and run.get("repository", {}).get("full_name") == REPO
            and run.get("head_repository", {}).get("full_name") == REPO
            and run.get("status") == "completed" and run.get("conclusion") == "success",
            "invalid run identity or conclusion")
    for engine in contract.get("engines", ENGINES):
        job = select(jobs, "candidate" if contract.get("desktop") else f"candidate ({engine})")
        require(job.get("status") == "completed" and job.get("conclusion") == "success"
                and job.get("run_id") == run_id and job.get("head_sha") == HEAD
                and job.get("run_attempt") == attempt, "invalid job identity or conclusion")
        step = select(job.get("steps", []), step_name)
        require(step.get("status") == "completed" and step.get("conclusion") == "success",
                "actual inference step missing or unsuccessful")

def verify_upload_window(meta, job):
    """Bind archive to the successful upload step; never infer attempt from name alone."""
    step = select(job.get("steps", []), "Run actions/upload-artifact@v4")
    require(step.get("status") == "completed" and step.get("conclusion") == "success",
            "artifact upload unsuccessful")
    def timestamp(value):
        require(isinstance(value, str) and value.endswith("Z"), "missing UTC timestamp")
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    start, end = timestamp(step.get("started_at")), timestamp(step.get("completed_at"))
    created, updated = timestamp(meta.get("created_at")), timestamp(meta.get("updated_at"))
    require(start <= created <= updated <= end, "artifact outside successful upload window")

def unpack_verified(meta, blob, engine, contract=None):
    contract = contract or BGE
    require(engine in ENGINES, "unknown engine")
    require(meta.get("name") == contract["candidate"] + "-" + engine
            and meta.get("expired") is False
            and meta.get("workflow_run", {}).get("id") == contract["run"]
            and meta.get("workflow_run", {}).get("head_sha") == HEAD
            and meta.get("workflow_run", {}).get("repository_id") == 1476433555
            and meta.get("workflow_run", {}).get("head_repository_id") == 1476433555
            and type(meta.get("id")) is int and meta["id"] > 0,
            "artifact identity mismatch")
    digest = meta.get("digest")
    require(isinstance(digest, str) and re.fullmatch(r"sha256:[a-f0-9]{64}", digest)
            and 0 < len(blob) <= LIMIT and meta.get("size_in_bytes") == len(blob)
            and hashlib.sha256(blob).hexdigest() == digest[7:], "archive digest or size mismatch")
    with zipfile.ZipFile(io.BytesIO(blob)) as archive:
        members = archive.infolist()
        require(len(members) == 1 and members[0].filename == engine + ".json"
                and 0 < members[0].file_size <= LIMIT, "unexpected archive contents")
        raw = archive.read(members[0])
    return raw, digest[7:]

def validate_artifact(meta, blob, engine, contract=None):
    contract = contract or BGE
    raw, digest = unpack_verified(meta, blob, engine, contract)
    expected_cases = contract["cases"]
    row = unique_json(raw)
    require(row.get("scope") == "isolated-" + contract["candidate"]
            and row.get("sha") == HEAD and row.get("engine") == engine
            and row.get("model") == contract["model"] and row.get("revision") == contract["revision"],
            "payload identity mismatch")
    require(row.get("passed") is True and row.get("fixtureGatePassed") is True
            and "failure" not in row and row.get("outbound") == []
            and row.get("installation") == "Download verified. Ready for local execution.",
            "fixture, installation or network gate failed")
    for flag in ("physicalDevice", "productionApproved", "redistributionApproved", "qualityCertified"):
        require(row.get(flag) is False, "unexpected approval flag")
    from specialist import check_record, check_case
    check_record(row, contract)
    cases = row.get("cases")
    require(isinstance(cases, list) and len(cases) == len(expected_cases), "incomplete fixture set")
    seen = set()
    for case in cases:
        cid = case.get("id")
        require(cid in expected_cases and cid not in seen, "unexpected or duplicate fixture")
        seen.add(cid)
        expected = expected_cases[cid]
        if contract.get("kind","ranking") != "ranking":
            check_case(case, expected, contract)
            continue
        scores = case.get("scores")
        require(isinstance(scores, list) and len(scores) == 3
                and all(type(x) in (int, float) and math.isfinite(x) for x in scores),
                "invalid retrieval scores")
        ranked = sorted(range(3), key=lambda i: -scores[i])
        require(case.get("ranked") == ranked and type(case.get("expected")) is int
                and case["expected"] == expected and ranked[0] == expected
                and scores[ranked[0]] > scores[ranked[1]]
                and case.get("correct") is True
                and (contract["dimensions"] is None or case.get("dimensions") == contract["dimensions"]),
                "frozen retrieval gate failed")
        if contract.get("timed"):
            ms = case.get("elapsedMs")
            require(type(ms) in (int, float) and math.isfinite(ms) and ms >= 0, "invalid elapsed time")
    return {"candidate": contract["candidate"], "engine": engine, "state": "artifact-fixtures-verified",
            "elapsed_ms": [c["elapsedMs"] for c in cases] if contract.get("timed") else None,
            "artifact_id": meta["id"], "archive_sha256": digest,
            "payload_sha256": hashlib.sha256(raw).hexdigest(), "fixtures": len(seen) + (len(row["documents"]) if contract.get("kind") == "ocr" else 0)}

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def request(url, token=None):
    headers = {"Accept": "application/vnd.github+json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    return urllib.request.build_opener(NoRedirect()).open(
        urllib.request.Request(url, headers=headers), timeout=30)

def bounded(response):
    with response:
        data = response.read(LIMIT + 1)
    require(len(data) <= LIMIT, "response size limit")
    return data

def api(path, token):
    return unique_json(bounded(request("https://api.github.com/repos/" + REPO + path, token)))

def download(artifact_id, token):
    url = "https://api.github.com/repos/" + REPO + "/actions/artifacts/" + str(artifact_id) + "/zip"
    try:
        return bounded(request(url, token))
    except urllib.error.HTTPError as e:
        location = e.headers.get("Location", "")
        e.close()
        # Never forward authorization to signed storage URLs.
        require(e.code in (301, 302, 303, 307, 308) and location.startswith("https://"),
                "artifact download unavailable")
        try:
            return bounded(request(location))
        except Exception:
            raise ValueError("signed artifact download unavailable") from None

def main():
    token = os.environ["GITHUB_TOKEN"]
    run = api(f"/actions/runs/{RUN}", token)
    jobs = complete(api(f"/actions/runs/{RUN}/attempts/1/jobs?per_page=100", token), "jobs")
    validate_run(run, jobs)
    artifacts = complete(api(f"/actions/runs/{RUN}/artifacts?per_page=100", token), "artifacts")
    results = []
    for engine in ENGINES:
        try:
            meta = select(artifacts, "bge-private-retrieval-" + engine)
            results.append(validate_artifact(meta, download(meta["id"], token), engine))
        except Exception as e:
            results.append({"engine": engine, "state": "blocked", "error_class": type(e).__name__})
    report = {"schema": "gateway.artifact-validation-pilot.v1", "source_head": HEAD,
              "source_run": RUN, "source_attempt": 1, "model": MODEL, "revision": REVISION,
              "capability": "retrieval", "results": results, "new_qualified_models": 0,
              "production_approved": False, "physical_device_certified": False,
              "limitations": ["Legacy artifact contains scores, not raw embedding vectors.",
                              "Model/runtime artifact hashes and license provenance not in this payload.",
                              "Artifact digest is supplied by GitHub, not independent model attestation.",
                              "Historical source run, no fresh inference."]}
    Path("qualification-artifact-pilot").mkdir(exist_ok=True)
    Path("qualification-artifact-pilot/report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report))
    require(all(r["state"] == "artifact-fixtures-verified" for r in results), "artifact obligations incomplete")

if __name__ == "__main__":
    main()
