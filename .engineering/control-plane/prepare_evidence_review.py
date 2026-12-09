"""Replay real historical ledger behavior, then build bounded English evidence statements.
This does not infer semantics from model output or execute untrusted generated code.
"""
import json
import subprocess
import sys
from pathlib import Path

SPEC=json.loads(Path(__file__).with_name("evidence-review.json").read_text())

def exact_checkout(path,expected):
    actual=subprocess.check_output(["git","-C",str(path),"rev-parse","HEAD"],text=True).strip()
    if actual!=expected:
        raise ValueError("historical checkout mismatch")

def probe(path):
    code = '''
import json
from ledger import validate,plan
missing={"schema":1,"revision":0,"tasks":[]}
valid={**missing,"lease":None}
def observe(fn,arg):
    try:
        value=fn(arg)
        return {"outcome":"accepted","value":value}
    except Exception as exc:
        return {"outcome":"rejected","exception":type(exc).__name__}
print(json.dumps({"missing":observe(validate,missing),"plan":observe(lambda x:plan(x,0),missing),"null":observe(validate,valid),"nullPlan":observe(lambda x:plan(x,0),valid)}))
'''
    out=subprocess.check_output([sys.executable,"-B","-c",code],cwd=path/".engineering/control-plane",timeout=30,text=True)
    return json.loads(out)

def cases_from_observations(old,new):
    if old["missing"]["outcome"]!="accepted" or old["plan"]!={"outcome":"rejected","exception":"KeyError"}:
        raise ValueError("original defect not reproduced")
    if new["missing"]!={"outcome":"rejected","exception":"ValueError"} or new["plan"]!={"outcome":"rejected","exception":"ValueError"}:
        raise ValueError("corrected missing-lease behavior not verified")
    if new["null"]["outcome"]!="accepted" or new["nullPlan"]!={"outcome":"accepted","value":{"action":"idle_or_blocked"}}:
        raise ValueError("null lease no longer accepted")
    # These statements express only direct observations, not inferred security or quality.
    premises={
        "baseline":"The original validator accepted a dictionary that was missing the lease key.",
        "repair":"The corrected validator rejected a dictionary that was missing the lease key.",
        "nullLease":"The corrected validator accepted a dictionary with a null lease.",
    }
    return [{"id":c["id"],"premise":premises[c["source"]],"hypothesis":c["hypothesis"],"expected":c["expected"]} for c in SPEC["cases"]]

def main():
    if len(sys.argv)!=4: raise ValueError("baseline, repair and output paths required")
    old,new,out=map(Path,sys.argv[1:])
    exact_checkout(old,SPEC["baseline"]);exact_checkout(new,SPEC["repair"])
    before,after=probe(old.resolve()),probe(new.resolve())
    cases=cases_from_observations(before,after)
    if len(cases)!=8 or len({c["id"] for c in cases})!=8:
        raise ValueError("frozen case coverage mismatch")
    out.write_text(json.dumps(cases,indent=2)+"\n")
    print("OBSERVED BEHAVIOR:",json.dumps({"baseline":before,"repair":after,"modelReviewCases":len(cases)}))

if __name__=="__main__": main()
