"""Live CAS test only on the dedicated test ledger, never the real queue."""
import copy
import os
import time
from ledger import Conflict, claim, fail, plan, validate, URL
from state_boundary import SeparatedStateStore, state_store_from_env

TEST_URL = URL.replace("control-plane-state.json", "control-plane-lock-test.json")

class TestStore(SeparatedStateStore):
    def request(self, method, url, body=None):
        if not (url == URL or url.startswith(URL+"?")):
            raise ValueError("unexpected ledger endpoint")
        return super().request(method,url.replace(URL,TEST_URL,1),body)

def main():
    store = state_store_from_env(writable=True,store_class=TestStore)
    head = os.environ["GITHUB_SHA"]
    now = int(time.time())
    s,sha = store.load()
    if s["lease"] is not None or len(s["tasks"]) != 1 or s["tasks"][0]["id"] != "EG94-lock-qualification":
        raise RuntimeError("test ledger not idle or wrong scope; audit required")
    # The disposable test ledger is reset only when no lease exists.
    if s["tasks"][0]["state"] != "ready" or s["tasks"][0]["attempts"]:
        reset = copy.deepcopy(s)
        reset["revision"] += 1
        reset["tasks"][0].update(state="ready",attempts=0)
        store.save(s,sha,reset)
        s,sha = store.load()
    a = claim(s,"qualification-writer-a",head,now)
    b = claim(s,"qualification-writer-b",head,now)
    store.save(s,sha,a)
    try:
        store.save(s,sha,b)
    except Conflict:
        pass
    else:
        raise RuntimeError("stale write unexpectedly succeeded")
    current,current_sha = store.load()
    if current != a or plan(current,now)["action"] != "busy":
        raise RuntimeError("winning lease not preserved")
    released = fail(current,a["lease"]["owner"],a["lease"]["nonce"],head,now)
    store.save(current,current_sha,released)
    final,_ = store.load()
    if final != released or final["lease"] is not None:
        raise RuntimeError("release not persisted")
    print("LIVE CAS PASS: one persisted claim, stale writer rejected, winning lease verified, release persisted; revision", final["revision"])

if __name__ == "__main__":
    main()
