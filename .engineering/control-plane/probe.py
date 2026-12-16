"""One bounded OpenRouter request; no repository contents, tools or model fallback."""
import json
import os
import secrets
import sys
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError, URLError

BASE = "https://openrouter.ai/api/v1"
MODEL = "recursive/flint-v1.1:free"
MAX_RESPONSE = 4 * 1024 * 1024

class Blocked(Exception):
    pass

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise Blocked("unexpected redirect")

def zero(value):
    if value is None or isinstance(value, bool):
        return False
    try:
        return Decimal(str(value)).is_finite() and Decimal(str(value)) == 0
    except (InvalidOperation, ValueError):
        return False

def validate_catalog(catalog):
    matches = [m for m in catalog["data"] if m.get("id") == MODEL]
    if len(matches) != 1 or not MODEL.endswith(":free"):
        raise Blocked("allowlisted free model not present")
    pricing = matches[0].get("pricing", {})
    if not all(k in pricing for k in ("prompt", "completion")) or not all(
            zero(v) for v in pricing.values()):
        raise Blocked("pricing missing or nonzero")

def request_body(nonce):
    return {"model": MODEL, "messages": [{"role": "user", "content":
            "Return exactly this verification string with no other text: " + nonce}],
            "max_tokens": 256, "stream": False,
            "provider": {"allow_fallbacks": False, "max_price":
                         {"prompt": 0, "completion": 0, "request": 0}},
            "usage": {"include": True}}

def validate_result(result, nonce):
    if result.get("model") not in (MODEL, MODEL.removesuffix(":free")):
        raise Blocked("unexpected model identity")
    usage = result.get("usage", {})
    if not zero(usage.get("cost")):
        raise Blocked("zero cost not established")
    if type(usage.get("completion_tokens")) is not int or usage["completion_tokens"] <= 0:
        raise Blocked("missing completion usage")
    choices = result.get("choices", [])
    if (len(choices) != 1 or choices[0].get("finish_reason") != "stop"
            or choices[0].get("message", {}).get("content", "").strip() != nonce):
        raise Blocked("live conformance check failed")
    if not isinstance(result.get("id"), str) or not result["id"]:
        raise Blocked("missing request id")
    return {"model": MODEL, "cost": 0, "completion_tokens": usage["completion_tokens"],
            "request_id": result["id"]}

def request(path, key=None, payload=None):
    if path == "/chat/completions":
        if os.environ.get("EG94_BUDGET_DAY") != datetime.now(timezone.utc).date().isoformat():
            raise Blocked("current UTC day reservation missing or expired")
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = "Bearer " + key
    req = Request(BASE + path, headers=headers,
                  data=None if payload is None else json.dumps(payload).encode())
    try:
        with build_opener(NoRedirect()).open(req, timeout=45) as r:
            data = r.read(MAX_RESPONSE + 1)
            if len(data) > MAX_RESPONSE:
                raise Blocked("response too large")
            return json.loads(data)
    except HTTPError as e:
        raise Blocked("HTTP " + str(e.code)) from None
    except (URLError, TimeoutError, ValueError):
        raise Blocked("transport or JSON failure") from None

def main():
    key = os.environ.get("OPENROUTER_API_KEY")
    if not key:
        raise Blocked("credential missing")
    validate_catalog(request("/models"))
    nonce = "EG94-" + secrets.token_hex(6)
    print(json.dumps(validate_result(
        request("/chat/completions", key, request_body(nonce)), nonce)))

if __name__ == "__main__":
    try:
        main()
    except Blocked as exc:
        print("BLOCKED: " + str(exc), file=sys.stderr)
        sys.exit(1)
    except Exception:
        print("BLOCKED: unexpected response schema or runtime error", file=sys.stderr)
        sys.exit(1)
