"""Real defect pilot: agent changes one file; trusted tests run in a second sandbox."""
import base64
from termination import validate_termination
from patch_guard import validate_patch
import difflib
import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent
IMAGE = "eg94-pilot:local"
PROMPT = ("Fix the existing independent-review defect in /work/queue.py. "
          "GitHub usernames are case insensitive; surrounding whitespace must not "
          "allow an owner to review their own work. Preserve all other acceptance "
          "rules. Make the smallest code change using editing tools. Do not create "
          "tests or any other files. Do not run shell commands. The complete original file "
          "is provided below so you do not need discovery or read calls. Make one targeted "
          "edit, then immediately return a short final answer. Do not re-read, run tests, "
          "or use planning tools after editing: the trusted verifier runs separately. "
          "There are at most six inference requests.")
FLAGS = ["--rm","--network=none","--cap-drop=ALL","--security-opt=no-new-privileges",
         "--pids-limit=128","--memory=2g","--cpus=2","--read-only",
         "--tmpfs","/tmp:rw,nosuid,nodev,size=768m,mode=1777","--user","1000:1000"]

def run(name, mounts, command, env, timeout):
    cmd = ["docker","run","--name",name,*FLAGS]
    for src,dst,mode in mounts:
        cmd += ["--mount",f"type=bind,source={src},target={dst}"+(",readonly" if mode=="ro" else "")]
    try:
        return subprocess.run(cmd+[IMAGE,*command],env=env,stdout=subprocess.PIPE,
                              stderr=subprocess.STDOUT,timeout=timeout)
    finally:
        subprocess.run(["docker","rm","-f",name],env=env,stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL,timeout=15)

def check_tree(work, filename="queue.py"):
    if set(p.name for p in work.iterdir()) != {filename}:
        raise RuntimeError("agent modified files outside scope")
    p = work/filename
    fd = os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        meta = os.fstat(fd)
        if not stat.S_ISREG(meta.st_mode) or meta.st_size > 20000:
            raise RuntimeError("candidate not a bounded regular file")
        with os.fdopen(fd,"rb",closefd=False) as f:
            data = f.read(20001)
        if len(data)>20000:
            raise RuntimeError("oversized candidate")
        return data.decode("utf-8")
    finally:
        os.close(fd)

def main():
    new = sys.argv[1:] == ["ledger"]
    if sys.argv[1:] and not new:
        raise ValueError("unknown pilot mode")
    filename = "ledger.py" if new else "queue.py"
    source = "ledger.py" if new else "pilot_baseline.py"
    prompt = ("Fix the actual ledger defect: validate(s) accepts state with no lease field, but plan(s) requires it. Add one explicit early missing-field guard raising ValueError in validate(s). Preserve all other logic. Edit only /work/ledger.py; do not run commands or tests; finish immediately." if new else PROMPT)
    key = os.environ.pop("OPENROUTER_API_KEY","")
    if not key:
        raise RuntimeError("credential missing")
    env = {"PATH":os.environ["PATH"],"HOME":os.environ["HOME"]}
    with tempfile.TemporaryDirectory(prefix="eg94-") as root:
        root = Path(root)
        root.chmod(0o755)
        work, trusted, socketdir = [root/n for n in ("work","trusted","socket")]
        for d in (work,trusted,socketdir):
            d.mkdir(mode=0o755)
        work.chmod(0o777)
        original = (HERE/source).read_text()
        (work/filename).write_text(original)
        (work/filename).chmod(0o666)
        test_files = ("ledger.py","probe.py","test_ledger.py","ledger_regression.py") if new else ("queue.py","probe.py","test_policy.py","pilot_regression.py")
        for name in test_files:
            shutil.copyfile(HERE/(source if name == filename else name),trusted/name)
            (trusted/name).chmod(0o644)
        tests = ["python3","-B","-m","unittest","-v"] + (["test_ledger","ledger_regression"] if new else ["test_policy","pilot_regression"])
        baseline = run("eg94-baseline",[(trusted,"/work","ro")],tests,env,45)
        baseline_text = baseline.stdout.decode("utf-8","replace")
        expected_count = "Ran 6 tests" if new else "Ran 8 tests"
        expected_failure = "FAILED (failures=1)" if new else "FAILED (failures=3)"
        expected_test = "test_missing_lease_is_rejected" if new else "test_identity_aliases_are_not_independent"
        if baseline.returncode != 1 or expected_test not in baseline_text or "AssertionError: ValueError not raised" not in baseline_text or expected_count not in baseline_text or expected_failure not in baseline_text:
            raise RuntimeError("baseline did not reproduce expected failure: "+repr(baseline_text[-1500:]))
        print("BASELINE: reproduced actual regression",flush=True)
        evidence = root/"evidence.jsonl"
        sock = socketdir/"inference.sock"
        proxy = subprocess.Popen([sys.executable,str(HERE/"free_proxy.py"),str(sock),str(evidence)],
                                 env=env|{"OPENROUTER_API_KEY":key,"EG94_BUDGET_DAY":os.environ.get("EG94_BUDGET_DAY","")},
                                 stdout=None,stderr=None)
        del key
        try:
            for _ in range(150):
                if sock.is_socket():
                    break
                if proxy.poll() is not None:
                    raise RuntimeError("free proxy startup failed")
                time.sleep(.2)
            else:
                raise RuntimeError("free proxy startup timed out")
            agent = run("eg94-agent",[(work,"/work","rw"),(socketdir,"/proxy","ro")],
                        ["sh","-c",'mkdir -p "$HOME"; node /opt/bridge.cjs & sleep 1; exec opencode run --model local/flint --format json "$1"',"pilot",prompt + "\n\nOriginal /work/" + filename + " (read-only context):\n" + original],env,300)
        finally:
            proxy.terminate()
            try:
                proxy.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proxy.kill()
                proxy.wait()
        rows = [json.loads(x) for x in evidence.read_text().splitlines()] if evidence.exists() else []
        print("LIVE EVIDENCE:",json.dumps(rows),flush=True)
        events_path = Path(str(evidence) + ".events")
        events = events_path.read_text().splitlines() if events_path.exists() else []
        print("PROXY EVENTS:",json.dumps(events),flush=True)
        try:
            termination = validate_termination(agent.returncode, rows, events)
        except RuntimeError:
            print("AGENT DIAGNOSTIC:",json.dumps(agent.stdout.decode("utf-8","replace")[-6000:]),flush=True)
            raise
        print("AGENT TERMINATION:", termination, flush=True)
        candidate = check_tree(work,filename)
        if candidate == original:
            print("AGENT DIAGNOSTIC:",json.dumps(agent.stdout.decode("utf-8","replace")[-6000:]),flush=True)
            raise RuntimeError("no agent-authored patch")
        patch = "".join(difflib.unified_diff(original.splitlines(True),candidate.splitlines(True),
                                            "a/"+filename,"b/"+filename))
        print("CANDIDATE_SHA256:",hashlib.sha256(candidate.encode()).hexdigest())
        print("PATCH_BASE64:",base64.b64encode(patch.encode()).decode())
        if new:
            from ledger_patch_guard import validate_ledger_patch
            validate_ledger_patch(original,candidate)
        else:
            validate_patch(original,candidate)
        (trusted/filename).write_text(candidate)
        # No proxy, secrets, writable workspace, or network in the verifier.
        final = run("eg94-verify",[(trusted,"/work","ro")],tests,env,45)
        output = final.stdout.decode("utf-8","replace")
        print("VERIFIER:",json.dumps(output),flush=True)
        if final.returncode or expected_count not in output or not output.rstrip().endswith("OK"):
            raise RuntimeError("unchanged acceptance tests failed")
        print("PASS: genuine agent-generated candidate passed unchanged tests; independent code review still required; termination=" + termination)

if __name__ == "__main__":
    main()
