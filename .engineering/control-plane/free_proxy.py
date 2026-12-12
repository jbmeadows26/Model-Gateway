"""Bounded Unix-socket proxy; no credential or direct internet in agent."""
import json
import os
import socketserver
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from probe import MODEL, Blocked, validate_catalog, request, zero

MAX_BODY = 200_000
MAX_CALLS = 6
ALIAS = "flint"
ALLOWED_TOOLS = {"read", "edit", "write", "glob", "grep", "todowrite"}

def sanitize(body):
    if not isinstance(body, dict) or body.get("model") != ALIAS:
        raise Blocked("model not allowed")
    messages = body.get("messages")
    if not isinstance(messages, list) or not messages or len(messages) > 100:
        raise Blocked("invalid messages")
    if len(json.dumps(messages).encode()) > MAX_BODY:
        raise Blocked("messages too large")
    if any(not isinstance(m, dict) or m.get("role") not in
           {"system", "user", "assistant", "tool", "developer"} for m in messages):
        raise Blocked("invalid message role")
    out = {"model": MODEL, "messages": messages, "max_tokens": 4096,
           "stream": False, "provider": {"allow_fallbacks": False,
           "max_price": {"prompt": 0, "completion": 0, "request": 0}},
           "usage": {"include": True}}
    tools = body.get("tools", [])
    if not isinstance(tools, list):
        raise Blocked("invalid tools")
    tools = [t for t in tools if isinstance(t, dict) and t.get("type") == "function"
             and isinstance(t.get("function"), dict)
             and t["function"].get("name") in ALLOWED_TOOLS]
    if tools:
        out["tools"] = tools
        out["tool_choice"] = "auto"
    return out

def checked(result):
    if result.get("model") not in (MODEL, MODEL.removesuffix(":free")):
        raise Blocked("unexpected model")
    usage = result.get("usage", {})
    if not zero(usage.get("cost")):
        raise Blocked("zero cost not established")
    if any(type(usage.get(k)) is not int or usage[k] < 0 for k in
           ("prompt_tokens", "completion_tokens", "total_tokens")) or not usage["completion_tokens"]:
        raise Blocked("missing usage")
    choices = result.get("choices", [])
    if len(choices) != 1 or choices[0].get("finish_reason") not in ("stop", "tool_calls", "length"):
        raise Blocked("invalid completion")
    if not isinstance(result.get("id"), str) or not result["id"]:
        raise Blocked("missing generation id")
    msg = choices[0].get("message", {})
    for t in msg.get("tool_calls") or []:
        if t.get("function", {}).get("name") not in ALLOWED_TOOLS:
            raise Blocked("unexpected tool call")
    if not msg.get("content") and not msg.get("tool_calls"):
        raise Blocked("empty completion")
    return {"id": result["id"], "object": "chat.completion", "created": result.get("created", 0),
            "model": ALIAS, "choices": choices, "usage": usage}

def sse(result):
    base = {k: result[k] for k in ("id", "created", "model")}
    base["object"] = "chat.completion.chunk"
    choice = result["choices"][0]
    msg = choice["message"]
    delta = {"role": "assistant"}
    if msg.get("content"):
        delta["content"] = msg["content"]
    if msg.get("tool_calls"):
        delta["tool_calls"] = [dict(t, index=i) for i,t in enumerate(msg["tool_calls"])]
    chunks = [dict(base, choices=[{"index":0,"delta":delta,"finish_reason":None}]),
              dict(base, choices=[{"index":0,"delta":{},"finish_reason":choice["finish_reason"]}]),
              dict(base, choices=[], usage=result["usage"])]
    return ("".join("data: " + json.dumps(c) + "\n\n" for c in chunks)
            + "data: [DONE]\n\n").encode()

class BudgetExhausted(Blocked):
    """All permitted requests completed successfully; no new request made."""

class Budget:
    def __init__(self, key, upstream=request):
        self.key, self.upstream, self.calls, self.evidence = key, upstream, 0, []
        self.blocked = False
    def complete(self, body):
        if self.blocked:
            raise Blocked("prior upstream failure")
        if self.calls >= MAX_CALLS:
            raise BudgetExhausted("request budget exhausted")
        payload = sanitize(body)
        self.calls += 1
        try:
            validate_catalog(self.upstream("/models"))
            result = checked(self.upstream("/chat/completions", self.key, payload))
            self.evidence.append({"id":result["id"],"cost":0,
                                  "completion_tokens":result["usage"]["completion_tokens"]})
            return result
        except Blocked as exc:
            self.blocked = True
            # Blocked messages originate only in trusted local probe/validation code.
            print("UPSTREAM BLOCK:", str(exc), flush=True)
            raise Blocked("upstream qualification failed") from None
        except Exception as exc:
            self.blocked = True
            print("UPSTREAM ERROR TYPE:", type(exc).__name__, flush=True)
            raise Blocked("upstream qualification failed") from None

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def send(self, status, data, mime="application/json"):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def do_POST(self):
        try:
            if self.path != "/v1/chat/completions":
                raise Blocked("endpoint denied")
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= MAX_BODY:
                raise Blocked("invalid body size")
            body = json.loads(self.rfile.read(size))
            result = self.server.budget.complete(body)
            # Append only verified metadata, never prompts or credentials.
            with open(self.server.evidence_path, "a") as f:
                f.write(json.dumps(self.server.budget.evidence[-1]) + "\n")
            if body.get("stream") is True:
                self.send(200, sse(result), "text/event-stream")
            else:
                self.send(200, json.dumps(result).encode())
        except BudgetExhausted:
            self.record_denial("budget_exhausted")
            self.send(400, b'{"error":{"message":"free-only proxy blocked request"}}')
        except Exception as exc:
            print("PROXY REJECTION:", type(exc).__name__, flush=True)
            self.server.budget.blocked = True
            self.record_denial("failure")
            self.send(400, b'{"error":{"message":"free-only proxy blocked request"}}')
    def record_denial(self, kind):
        with open(self.server.evidence_path + ".events", "a") as f:
            f.write(kind + "\n")

def main():
    import sys
    path, evidence = sys.argv[1:]
    key = os.environ.pop("OPENROUTER_API_KEY", "")
    if not key:
        raise SystemExit("credential missing")
    validate_catalog(request("/models"))
    with socketserver.UnixStreamServer(path, Handler) as server:
        server.budget = Budget(key)
        server.evidence_path = evidence
        os.chmod(path, 0o666)
        server.serve_forever()

if __name__ == "__main__":
    main()
