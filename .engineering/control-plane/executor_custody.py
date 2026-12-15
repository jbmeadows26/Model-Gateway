"""Frozen supervisor executor custody. No model calls or GitLab access.

The sentinel and App identity lanes are distinct. The owner wakes a bounded
policy; GitHub's native bot initiates the protected environment. The App key
is never referenced by an owner-triggered or mutable-ref credential job.
"""
import base64
import datetime as dt
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

REPO = "jbmeadows26/Model-Gateway"
REPO_ID = 1476433555
OWNER = "jbmeadows26"
OWNER_ID = 73440291
BOT = "github-actions[bot]"
APP = "elephant-gateway-executor"
APP_ID = 6227699
APP_BOT = APP + "[bot]"
BRANCH = "qualification/executor-broker"
REF = "refs/heads/" + BRANCH
WORKFLOW = ".github/workflows/eg94-github-supervisor.yml"
SECURITY = ".github/workflows/shared-engineering-security.yml"
ENV = "eg94-executor-custody"
RULE = "eg94-executor-immutability"
SENTINEL = "eg94-custody-probe-v1"
PREFIX = "/repos/" + REPO
JOBS = {"control-plane-regressions", "security-regressions", "secret-scan",
        "dependency-audit (.engineering/control-plane)",
        "dependency-audit (.engineering/control-plane/browser-tools)",
        "dependency-audit (.engineering/control-plane/cpu-tools)"}
STAGES = {"request", "native-dispatch", "native", "verified", "app-dispatch", "app"}

class Denied(RuntimeError):
    pass

def need(ok, reason):
    if not ok:
        raise Denied(reason)

def canonical(x):
    return json.dumps(x, sort_keys=True, separators=(",", ":"), ensure_ascii=True)

def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()

def sha40(s):
    return type(s) is str and re.fullmatch("[0-9a-f]{40}", s) is not None

def hex64(s):
    return type(s) is str and re.fullmatch("[0-9a-f]{64}", s) is not None

def pos(x):
    return type(x) is int and x > 0

def strict_json(s):
    def pairs(items):
        d = {}
        for k, v in items:
            need(k not in d, "duplicate JSON key")
            d[k] = v
        return d
    return json.loads(s, object_pairs_hook=pairs)

def timestamp(value):
    return dt.datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

class API:
    def __init__(self, token):
        need(type(token) is str and token, "missing API credential")
        self._token = token
        self._opener = urllib.request.build_opener(
            urllib.request.ProxyHandler({}), NoRedirect())
    def call(self, method, path, payload=None, expected=(200,)):
        need(path.startswith("/") and not path.startswith("//")
             and "\n" not in path and "\r" not in path, "invalid API path")
        request = urllib.request.Request(
            "https://api.github.com" + path,
            data=None if payload is None else canonical(payload).encode(),
            method=method, headers={
                "Authorization": "Bearer " + self._token,
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2026-03-10",
                "Content-Type": "application/json"})
        try:
            with self._opener.open(request, timeout=20) as response:
                status = response.status
                raw = response.read(1048577)
                need(status in expected and len(raw) <= 1048576,
                     "unexpected API success response")
                return status, strict_json(raw.decode()) if raw else None
        except urllib.error.HTTPError as exc:
            need(exc.code in expected, "unexpected API HTTP status " + str(exc.code))
            return exc.code, None
        except (urllib.error.URLError, TimeoutError, ValueError):
            raise Denied("ambiguous API response; no retry") from None
    def get(self, path):
        return self.call("GET", PREFIX + path)[1]

def run_context(env, actor):
    head = env.get("GITHUB_SHA")
    rid = env.get("GITHUB_RUN_ID", "")
    need(sha40(head) and rid.isdecimal() and pos(int(rid)), "invalid run identity")
    need(env.get("GITHUB_REPOSITORY") == REPO
         and env.get("GITHUB_REPOSITORY_ID") == str(REPO_ID)
         and env.get("GITHUB_REF") == REF
         and env.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
         and env.get("GITHUB_RUN_ATTEMPT") == "1"
         and env.get("GITHUB_ACTOR") == actor
         and env.get("GITHUB_TRIGGERING_ACTOR") == actor
         and env.get("GITHUB_WORKFLOW_REF") == REPO + "/" + WORKFLOW + "@" + REF
         and env.get("GITHUB_WORKFLOW_SHA") == head, "unapproved execution context")
    return head, int(rid)

def verify_run(run, head, branch, event, path, actor=None, terminal=False):
    need(run.get("head_sha") == head and run.get("head_branch") == branch
         and run.get("repository", {}).get("id") == REPO_ID
         and run.get("head_repository", {}).get("id") == REPO_ID
         and run.get("event") == event
         and run.get("path", "").split("@")[0] == path
         and type(run.get("run_attempt")) is int and run["run_attempt"] == 1,
         "foreign or replayed workflow run")
    if actor is not None:
        need(run.get("actor", {}).get("login") == actor
             and run.get("triggering_actor", {}).get("login") == actor,
             "wrong server-attributed actor")
    if terminal:
        need(run.get("status") == "completed" and run.get("conclusion") == "success",
             "source run not successful")

def security_evidence(api, head, run_id=None):
    if run_id is None:
        runs = api.get("/actions/workflows/shared-engineering-security.yml/runs?"
                       + urllib.parse.urlencode({"head_sha": head, "event": "pull_request",
                                                  "status": "success", "per_page": 10}))
        valid = [r for r in runs["workflow_runs"] if r.get("run_attempt") == 1]
        need(len(valid) == 1, "exactly one successful first-attempt security run required")
        run_id = valid[0]["id"]
    need(pos(run_id), "invalid source run")
    run = api.get("/actions/runs/" + str(run_id))
    verify_run(run, head, "engineering/control-plane", "pull_request", SECURITY, terminal=True)
    result = api.get("/actions/runs/" + str(run_id) + "/attempts/1/jobs?per_page=100")
    jobs = result["jobs"]
    need(result["total_count"] == len(jobs) and len(jobs) == len(JOBS)
         and {j["name"] for j in jobs} == JOBS
         and all(j["conclusion"] == "success" for j in jobs),
         "incomplete exact-head security evidence")
    return run_id

def authorization(raw, head, now):
    if not raw:
        return {"mode": "sentinel", "head": head}
    a = strict_json(raw)
    need(type(a) is dict and set(a) == {"version", "mode", "head", "ci_run",
         "qa_comment", "qa_sha256", "owner_comment", "owner_sha256", "expires"},
         "invalid authorization schema")
    need(type(a["version"]) is int and a["version"] == 1
         and a["mode"] == "app-identity-only" and a["head"] == head
         and sha40(head) and pos(a["ci_run"]) and pos(a["qa_comment"])
         and pos(a["owner_comment"]) and a["qa_comment"] != a["owner_comment"]
         and hex64(a["qa_sha256"]) and hex64(a["owner_sha256"])
         and pos(a["expires"]) and now < a["expires"] <= now + 7*86400,
         "invalid or expired exact-action authorization")
    return a

def verify_review_records(api, a):
    if a["mode"] == "sentinel":
        return
    records = [api.get("/issues/comments/" + str(a[key]))
               for key in ("qa_comment", "owner_comment")]
    for rec, key, hashkey in zip(records, ("qa_comment", "owner_comment"),
                                  ("qa_sha256", "owner_sha256")):
        need(rec.get("id") == a[key]
             and rec.get("issue_url") == "https://api.github.com" + PREFIX + "/issues/95"
             and rec.get("user", {}).get("id") == OWNER_ID
             and digest(rec.get("body", "")) == a[hashkey],
             "review evidence identity or digest mismatch")
    q, o = records
    # #002 permits an independently performed QA agent disposition recorded under
    # the owner's account. The explicit owner-controlled contract pins its digest;
    # this does not infer a separate agent from the GitHub username.
    expected_qa = ("EG94 executor custody QA #002 PASS\nHead: " + a["head"]
                   + "\nCI run: " + str(a["ci_run"]) + "\nScope: app-identity-only\n")
    expected_owner = ("EG94 executor custody owner authorization\nHead: " + a["head"]
                      + "\nQA comment: " + str(a["qa_comment"])
                      + "\nScope: app-identity-only\n")
    need(q["body"].startswith(expected_qa) and o["body"].startswith(expected_owner)
         and timestamp(q["created_at"]) < timestamp(o["created_at"]),
         "missing separate exact-action review and owner authorization records")

def verify_environment_data(e, policies):
    rules = [x for x in e.get("protection_rules", []) if x.get("type") == "required_reviewers"]
    need(e.get("name") == ENV and len(rules) == 1
         and rules[0].get("prevent_self_review") is True
         and [(x.get("type"), x.get("reviewer", {}).get("id")) for x in rules[0]["reviewers"]]
         == [("User", OWNER_ID)]
         and e.get("deployment_branch_policy") == {"protected_branches": False,
                                                  "custom_branch_policies": True}
         and e.get("can_admins_bypass", False) is False
         and policies.get("total_count") == 1
         and [(p.get("name"), p.get("type")) for p in policies.get("branch_policies", [])]
         == [(BRANCH, "branch")], "custody environment not exactly restricted")
    return e["id"]

def environment(api):
    path = "/environments/" + ENV
    return verify_environment_data(api.get(path), api.get(path + "/deployment-branch-policies"))

def verify_approval(reviews, eid):
    relevant = [x for x in reviews if any(e.get("id") == eid and e.get("name") == ENV
                                         for e in x.get("environments", []))]
    need(len(relevant) == 1 and relevant[0].get("state") == "approved"
         and relevant[0].get("user", {}).get("id") == OWNER_ID,
         "exact owner approval not recorded")

def frozen(api, head):
    ref = api.get("/git/ref/heads/" + BRANCH)
    need(ref.get("object", {}).get("sha") == head, "broker branch changed")
    rules = api.get("/rules/branches/" + urllib.parse.quote(BRANCH, safe=""))
    ids = [{x.get("ruleset_id") for x in rules if x.get("type") == t}
           for t in ("update", "deletion")]
    need(len(ids[0] & ids[1]) == 1, "immutable broker rules missing")
    rid = next(iter(ids[0] & ids[1]))
    need(pos(rid), "invalid ruleset identity")
    rule = api.get("/rulesets/" + str(rid))
    condition = rule.get("conditions", {}).get("ref_name", {})
    need(rule.get("name") == RULE and rule.get("enforcement") == "active"
         and rule.get("target") == "branch"
         and condition.get("include") == ["refs/heads/qualification/executor-*"]
         and condition.get("exclude") == []
         and rule.get("bypass_actors", []) == []
         and {"update", "deletion"} <= {x["type"] for x in rule["rules"]},
         "ruleset is not the required immutable namespace")
    # GitHub can omit bypass actors from a read-only API response.
    # The owner must verify the empty bypass list in the UI; live native
    # mutation-denial tests are additionally required before real App custody.

def record(a, stage, source, run, child=0):
    need(stage in STAGES and pos(source) and pos(run)
         and type(child) is int and child >= 0, "invalid claim fields")
    return {"version": 1, "head": a["head"], "mode": a["mode"],
            "authorization": digest(canonical(a)), "stage": stage,
            "source": source, "run": run, "child": child}

def claim_name(a, stage):
    need(stage in STAGES and sha40(a["head"])
         and a["mode"] in {"sentinel", "app-identity-only"}, "invalid claim namespace")
    return ("qualification/executor-claim-" + a["head"] + "-" +
            ("probe" if a["mode"] == "sentinel" else "app") + "-" + stage)

def read_claim(api, a, stage):
    name = claim_name(a, stage)
    ref = api.get("/git/ref/heads/" + name)
    obj = ref["object"]
    need(obj.get("type") == "commit" and sha40(obj.get("sha")), "invalid claim ref")
    c = api.get("/git/commits/" + obj["sha"])
    base = api.get("/git/commits/" + a["head"])
    need(c.get("sha") == obj["sha"] and c["tree"]["sha"] == base["tree"]["sha"]
         and [x["sha"] for x in c["parents"]] == [a["head"]], "claim changed source")
    value = strict_json(c["message"])
    need(value == record(a, stage, value["source"], value["run"], value["child"])
         and type(value["version"]) is int and canonical(value) == c["message"],
         "claim record mismatch")
    return value, obj["sha"]

def create_claim(api, a, stage, source, run, child=0):
    value = record(a, stage, source, run, child)
    name = claim_name(a, stage)
    base = api.get("/git/commits/" + a["head"])
    _, commit = api.call("POST", PREFIX + "/git/commits", {
        "message": canonical(value), "tree": base["tree"]["sha"],
        "parents": [a["head"]]}, (201,))
    need(sha40(commit.get("sha")), "invalid claim commit")
    # Atomic create, never overwrite or retry. A conflict consumes no new authority.
    api.call("POST", PREFIX + "/git/refs",
             {"ref": "refs/heads/" + name, "sha": commit["sha"]}, (201,))
    observed, observed_sha = read_claim(api, a, stage)
    need(observed == value and observed_sha == commit["sha"], "claim readback mismatch")
    return observed_sha

def negative_claim_controls(api, a, original):
    name = claim_name(a, "request")
    path = PREFIX + "/git/refs/heads/" + name
    api.call("POST", PREFIX + "/git/refs",
             {"ref": "refs/heads/" + name, "sha": original}, (409, 422))
    base = api.get("/git/commits/" + original)
    _, child = api.call("POST", PREFIX + "/git/commits",
                       {"message": "EG94 synthetic denied update",
                        "tree": base["tree"]["sha"], "parents": [original]}, (201,))
    need(sha40(child.get("sha")), "invalid negative-control commit")
    api.call("PATCH", path, {"sha": child["sha"], "force": False}, (403, 422))
    api.call("DELETE", path, expected=(403, 422))
    need(read_claim(api, a, "request")[1] == original, "immutable claim was modified")
    print("PASS: duplicate creation, valid fast-forward and deletion denied")

def dispatch(api):
    _, result = api.call("POST", PREFIX + "/actions/workflows/eg94-github-supervisor.yml/dispatches",
                         {"ref": BRANCH, "return_run_details": True}, (200,))
    need(type(result) is dict and pos(result.get("workflow_run_id")),
         "dispatch did not return authenticated child run id")
    return result["workflow_run_id"]

def source_policy(api, a):
    frozen(api, a["head"])
    environment(api)
    source = security_evidence(api, a["head"], a.get("ci_run"))
    verify_review_records(api, a)
    return source

def probe_prerequisite(api, a):
    if a["mode"] == "sentinel":
        return
    probe = {"mode": "sentinel", "head": a["head"]}
    receipt, _ = read_claim(api, probe, "verified")
    run = api.get("/actions/runs/" + str(receipt["run"]))
    verify_run(run, a["head"], BRANCH, "workflow_dispatch", WORKFLOW, BOT, True)
    verify_approval(api.get("/actions/runs/" + str(receipt["run"]) + "/approvals"),
                    environment(api))

def verify_native_chain(api, a, run_id):
    request, _ = read_claim(api, a, "request")
    receipt, _ = read_claim(api, a, "native-dispatch")
    need(receipt["source"] == request["source"] and receipt["run"] == request["run"]
         and receipt["child"] == run_id and request["child"] == 0, "unbound native trigger")
    parent = api.get("/actions/runs/" + str(request["run"]))
    verify_run(parent, a["head"], BRANCH, "workflow_dispatch", WORKFLOW, OWNER, True)
    current = api.get("/actions/runs/" + str(run_id))
    verify_run(current, a["head"], BRANCH, "workflow_dispatch", WORKFLOW, BOT)
    need(source_policy(api, a) == request["source"], "source authorization changed")
    probe_prerequisite(api, a)
    return request["source"]

def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=")

def app_jwt(key, now=None):
    need(type(key) is str and key.startswith("-----BEGIN "), "missing App PEM")
    now = int(time.time()) if now is None else now
    data = b64(b'{"alg":"RS256","typ":"JWT"}') + b"." + b64(
        canonical({"iat": now-30, "exp": now+540, "iss": str(APP_ID)}).encode())
    fd = os.memfd_create("eg94-app-signing", os.MFD_CLOEXEC)
    try:
        with os.fdopen(os.dup(fd), "wb") as f:
            f.write(key.encode())
        os.lseek(fd, 0, os.SEEK_SET)
        result = subprocess.run(["/usr/bin/openssl", "dgst", "-sha256", "-sign",
                                 "/proc/self/fd/" + str(fd)], input=data, pass_fds=(fd,),
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                env={"PATH": "/usr/bin:/bin"}, check=False, timeout=10)
        need(result.returncode == 0 and len(result.stdout) >= 128, "App signing failed")
        return (data + b"." + b64(result.stdout)).decode()
    finally:
        os.close(fd)

def enabled_permissions(p):
    return {k: v for k, v in p.items() if v != "none"}

def verify_app(app, installation):
    need(app.get("id") == APP_ID and app.get("slug") == APP
         and enabled_permissions(app["permissions"]) == {"actions": "write", "metadata": "read"}
         and installation.get("app_id") == APP_ID
         and installation.get("account", {}).get("id") == OWNER_ID
         and installation.get("repository_selection") == "selected"
         and installation.get("suspended_at") is None
         and enabled_permissions(installation["permissions"]) == {"actions": "write", "metadata": "read"}
         and pos(installation.get("id")), "App registration or installation scope mismatch")

def verify_repositories(result):
    need(result.get("total_count") == 1
         and [(x.get("id"), x.get("full_name"), x.get("private")) for x in result["repositories"]]
         == [(REPO_ID, REPO, False)], "App installation includes unintended repositories")

def token_operation(jwt_api, installation_id, permissions, operation, scoped=True):
    payload = {"permissions": {"actions": permissions}}
    if scoped:
        payload["repository_ids"] = [REPO_ID]
    _, response = jwt_api.call("POST", "/app/installations/" + str(installation_id)
                               + "/access_tokens", payload, (201,))
    token = response.get("token")
    need(type(token) is str and token, "installation token unavailable")
    api = API(token)
    try:
        now = time.time()
        need(enabled_permissions(response["permissions"]) ==
             {"actions": permissions, "metadata": "read"}
             and now < timestamp(response["expires_at"]) <= now + 3660,
             "installation token permission or lifetime mismatch")
        verify_repositories(api.call("GET", "/installation/repositories?per_page=100")[1])
        return operation(api)
    finally:
        # Never log a token or retry an ambiguous dispatch. Revoke even on denial.
        api.call("DELETE", "/installation/token", expected=(204,))

def app_dispatch(key):
    jwt_api = API(app_jwt(key))
    app = jwt_api.call("GET", "/app")[1]
    installs = jwt_api.call("GET", "/app/installations?per_page=100")[1]
    need(type(installs) is list and len(installs) == 1, "unexpected App installation count")
    installation = installs[0]
    verify_app(app, installation)
    # Audit the entire selected installation with an Actions-read token,
    # then mint a separate single-repository Actions-write token for one dispatch.
    token_operation(jwt_api, installation["id"], "read", lambda _: None, scoped=False)
    return token_operation(jwt_api, installation["id"], "write", dispatch, scoped=True)

def output(name, value):
    need(name in {"mode", "child"} and (pos(value) or value in {"sentinel", "app-identity-only"}),
         "invalid nonsecret output")
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
        out.write(name + "=" + str(value) + "\n")

def main(command):
    raw = os.environ.pop("AUTHORIZATION", "")
    actor = {"authorize": OWNER, "preflight": BOT, "sentinel": BOT, "app-key": BOT,
             "seal-probe": BOT, "seal-app": BOT, "app-recipient": APP_BOT}[command]
    head, run_id = run_context(os.environ, actor)
    a = authorization(raw, head, int(time.time()))
    api = API(os.environ.pop("NATIVE_TOKEN", ""))
    if command in {"authorize", "preflight", "seal-probe", "seal-app", "app-recipient"}:
        need(not any(os.environ.pop(k, "") for k in ("OUTSIDE_SENTINEL", "OUTSIDE_APP_KEY",
                                                    "OUTSIDE_READER")), "secret leaked outside environment")
    if command == "authorize":
        source = source_policy(api, a)
        probe_prerequisite(api, a)
        original = create_claim(api, a, "request", source, run_id)
        if a["mode"] == "sentinel":
            negative_claim_controls(api, a, original)
        child = dispatch(api)
        create_claim(api, a, "native-dispatch", source, run_id, child)
        print("Authorized one native dispatch:", child)
    elif command == "app-recipient":
        need(a["mode"] == "app-identity-only", "App dispatch outside approved scope")
        receipt, _ = read_claim(api, a, "app-dispatch")
        need(receipt["child"] == run_id, "unbound App run")
        native = api.get("/actions/runs/" + str(receipt["run"]))
        verify_run(native, head, BRANCH, "workflow_dispatch", WORKFLOW, BOT, True)
        source = verify_native_chain(api, a, receipt["run"])
        claim, _ = read_claim(api, a, "native")
        need(claim["run"] == receipt["run"] and claim["source"] == source
             and receipt["source"] == source, "unbound App custody")
        verify_approval(api.get("/actions/runs/" + str(receipt["run"]) + "/approvals"), environment(api))
        verify_run(api.get("/actions/runs/" + str(run_id)), head, BRANCH,
                   "workflow_dispatch", WORKFLOW, APP_BOT)
        create_claim(api, a, "app", source, run_id)
        print("PASS: exact App identity, authorized native custody chain and one-shot receipt; no GitLab release")
    else:
        source = verify_native_chain(api, a, run_id)
        if command == "preflight":
            create_claim(api, a, "native", source, run_id)
            output("mode", a["mode"])
            print("PASS: authenticated one-shot native trigger; awaiting owner environment review")
            return
        claim, _ = read_claim(api, a, "native")
        need(claim["run"] == run_id and claim["source"] == source, "wrong native claim")
        verify_approval(api.get("/actions/runs/" + str(run_id) + "/approvals"), environment(api))
        if command == "sentinel":
            need(a["mode"] == "sentinel" and os.environ.pop("SENTINEL_VALUE", "") == SENTINEL,
                 "sentinel unavailable or wrong mode")
            print("PASS: native bot trigger, distinct owner approval, environment-only sentinel")
        elif command == "app-key":
            need(a["mode"] == "app-identity-only", "App key release not authorized")
            child = app_dispatch(os.environ.pop("APP_PRIVATE_KEY", ""))
            output("child", child)
            print("PASS: scoped App dispatch and token revocation; child", child)
        elif command == "seal-probe":
            need(a["mode"] == "sentinel", "wrong sentinel receipt mode")
            create_claim(api, a, "verified", source, run_id)
            print("PASS: sentinel custody receipt sealed")
        elif command == "seal-app":
            need(a["mode"] == "app-identity-only", "wrong App receipt mode")
            child = os.environ.get("APP_CHILD", "")
            need(child.isdecimal() and pos(int(child)), "invalid App child run")
            create_claim(api, a, "app-dispatch", source, run_id, int(child))
            print("PASS: App dispatch receipt sealed")

if __name__ == "__main__":
    try:
        main(sys.argv[1])
    except Denied as exc:
        print("BLOCKED:", str(exc), file=sys.stderr)
        sys.exit(1)
    except Exception:
        # Never render an exception/response that could contain credentials.
        print("BLOCKED: malformed evidence or unexpected execution failure; no retry", file=sys.stderr)
        sys.exit(1)
