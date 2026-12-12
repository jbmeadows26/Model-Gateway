"""No paid inference. Inspect dedicated key metadata without logging it."""
import os
from probe import request, zero
def main():
    if os.environ.get("EG94_HOSTED_INFERENCE_APPROVED")!="true":
        raise SystemExit("BLOCKED: hosted provider contact not approved")
    key=os.environ.get("OPENROUTER_API_KEY","")
    if not key:
        raise SystemExit("BLOCKED: dedicated environment-only EG94_OPENROUTER_API_KEY missing")
    result=request("/key",key)
    data=result.get("data",{})
    if not zero(data.get("limit")) or not zero(data.get("limit_remaining")):
        raise SystemExit("BLOCKED: dedicated key zero-dollar limit not verified")
    print("Dedicated key authenticated; zero-dollar key limit verified (account billing separate)")
if __name__=="__main__":
    main()
