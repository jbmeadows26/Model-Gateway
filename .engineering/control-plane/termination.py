"""Classify trusted proxy records independently of agent CLI messages."""
MAX_CALLS = 6

def validate_termination(returncode, rows, events):
    if not 1 <= len(rows) <= MAX_CALLS:
        raise RuntimeError("missing or excessive live evidence")
    ids = []
    for row in rows:
        if (type(row.get("cost")) is not int or row["cost"] != 0
                or type(row.get("completion_tokens")) is not int
                or row["completion_tokens"] <= 0
                or not isinstance(row.get("id"), str) or not row["id"]):
            raise RuntimeError("invalid inference evidence")
        ids.append(row["id"])
    if len(set(ids)) != len(ids):
        raise RuntimeError("duplicate inference evidence")
    if any(e != "budget_exhausted" for e in events):
        raise RuntimeError("proxy failure; qualification blocked")
    if events:
        if len(rows) != MAX_CALLS:
            raise RuntimeError("inconsistent budget stop")
        return "budget_exhausted"
    if returncode != 0:
        raise RuntimeError("unexplained agent failure")
    return "normal"
