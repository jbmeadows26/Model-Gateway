"""Bounded event classifier: read-only, no autonomous rerun or code writes."""
def route(status, conclusion, job_name, attempt, known_infrastructure=False):
    if type(attempt) is not int or attempt < 1:
        raise ValueError("invalid attempt")
    if status != "completed":
        return "wait"
    if conclusion == "success":
        return "request_independent_review"
    if conclusion in ("skipped","neutral"):
        return "not_qualified"
    if conclusion in ("failure","timed_out","cancelled"):
        if attempt >= 2:
            return "audit"
        if known_infrastructure and job_name == "unit":
            return "request_one_infrastructure_retry"
        return "queue_correction"
    return "audit"
