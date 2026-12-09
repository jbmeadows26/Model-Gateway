"""Pure scheduling policy; no remote writes, locking or implicit completion."""
from dataclasses import dataclass, replace
import re

SHA = re.compile(r"[0-9a-f]{40}")
MAX_ATTEMPTS = 2

@dataclass(frozen=True)
class Task:
    id: str
    priority: int = 0
    dependencies: tuple = ()
    state: str = "ready"
    owner: str = ""
    attempts: int = 0
    head: str = ""

def select(tasks):
    """Return one eligible assignment; do not mutate or claim it."""
    tasks = list(tasks)
    by_id = {t.id: t for t in tasks}
    if len(by_id) != len(tasks):
        raise ValueError("duplicate task id")
    active = [t for t in tasks if t.state == "running"]
    if len(active) > 1:
        raise ValueError("multiple active assignments")
    if active:
        return None
    eligible = [t for t in tasks if t.state == "ready" and not t.owner
                and t.attempts < MAX_ATTEMPTS and all(
                    d in by_id and by_id[d].state == "verified"
                    for d in t.dependencies)]
    return min(eligible, key=lambda t: (t.priority, t.id), default=None)

def claim(task, owner, head):
    if (task.state != "ready" or task.owner or not owner.strip()
            or task.attempts >= MAX_ATTEMPTS or not SHA.fullmatch(head)):
        raise ValueError("invalid claim")
    return replace(task, state="running", owner=owner,
                   attempts=task.attempts + 1, head=head)

def failure(task, owner, head):
    if task.state != "running" or not owner or task.owner != owner or task.head != head:
        raise ValueError("stale or unauthorized failure")
    return replace(task, state="audit" if task.attempts >= MAX_ATTEMPTS else "ready",
                   owner="", head="")

def verify(task, owner, head, *, reviewer, reviewed_head, ci_head,
           ci_pass, review_pass, real_evidence, evidence_id):
    if (task.state != "running" or not owner or task.owner != owner
            or not SHA.fullmatch(head) or task.head != head
            or reviewed_head != head or ci_head != head
            or not reviewer.strip()
            or reviewer.strip().lower() == owner.strip().lower()
            or ci_pass is not True or review_pass is not True
            or real_evidence is not True or not evidence_id.strip()):
        raise ValueError("acceptance gate blocked")
    return replace(task, state="verified", owner="")
