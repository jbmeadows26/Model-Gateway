"""Independent deterministic gate for one actual supervisor defect. No arbitrary model code."""
import ast
import hashlib
import importlib.util
import json
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
def load_module(path):
    spec=importlib.util.spec_from_file_location("baseline_supervisor",path)
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);return mod
def validate(answer):
    if not isinstance(answer,str) or len(answer)>2000: raise ValueError("invalid candidate")
    text=answer.strip()
    match=re.fullmatch(r"```(?:python)?\s*\n([\s\S]*?)\n```",text)
    if match:text=match.group(1)
    tree=ast.parse(text)
    # Only this side-effect-free wrapper contract can be evaluated.
    reference=ast.parse("def collect_track(api, track):\n    try:\n        return (True, collect(api, track))\n    except Exception:\n        return (False, track[1])\n")
    if ast.dump(tree,include_attributes=False)!=ast.dump(reference,include_attributes=False):
        raise ValueError("candidate outside narrowly reviewed AST contract")
    return tree,text
def main():
    baseline,record=sys.argv[1:]
    data=json.loads(Path(record).read_text())
    assert data["schema"]==1 and data["model"]=="onnx-community/Qwen2.5-Coder-1.5B-Instruct"
    assert data["revision"]=="774cc908b6c2be23bc4e8d4e401e4f8b8fba7daf" and data["head"]==os.environ["GITHUB_SHA"]
    assert data["task"]=="supervisor-partial-failure-isolation" and data["nativeInference"] is True and data["network"]=="docker-none" and data["productionApproved"] is False
    source=Path(baseline).read_text()
    anchor="tracks=list(pool.map(lambda t:collect(api,t),TRACKS))"
    assert source.count(anchor)==1
    mod=load_module(baseline)
    class BrokenAPI:
        def __init__(self,broken):self.broken=broken
        def call(self,method,path,query=None,body=None):
            assert method=="GET"
            if path.startswith("/pulls/"):
                pr=int(path.split("/")[-1])
                if pr in self.broken:raise RuntimeError("PRIVATE ERROR MUST NOT LEAK")
                t=next(t for t in mod.TRACKS if t[1]==pr)
                return {"number":pr,"state":"open","head":{"ref":t[2],"sha":"a"*40,"repo":{"full_name":mod.REPO}}}
            if path=="/actions/runs":return {"workflow_runs":[],"total_count":0}
            raise AssertionError("unexpected request")
    tracks=list(mod.TRACKS)
    with ThreadPoolExecutor(max_workers=4) as pool:
        try:list(pool.map(lambda t:mod.collect(BrokenAPI({81}),t),tracks))
        except RuntimeError:pass
        else:raise AssertionError("original defect no longer reproduced")
    tree,text=validate(data["answer"])
    namespace={"__builtins__":{"Exception":Exception},"collect":mod.collect}
    exec(compile(tree,"reviewed-candidate","exec"),namespace)
    wrapper=namespace["collect_track"]
    tests=0
    for failed in (set(),{81},{81,93,87},{t[1] for t in tracks}):
        with ThreadPoolExecutor(max_workers=4) as pool:
            results=list(pool.map(lambda t:wrapper(BrokenAPI(failed),t),tracks))
        assert len(results)==len(tracks)
        assert [r[1] for r in results if not r[0]]==[t[1] for t in tracks if t[1] in failed]
        assert [r[1]["pr"] for r in results if r[0]]==[t[1] for t in tracks if t[1] not in failed]
        assert "PRIVATE ERROR" not in repr(results)
        tests+=1
    for unsafe in ("import os\n"+text,text+"\nprint('x')",text.replace("track[1]","str(Exception)")):
        try:validate(unsafe)
        except (ValueError,SyntaxError):tests+=1
        else:raise AssertionError("unsafe candidate accepted")
    print("AGENTIC LOCAL CORRECTION:",json.dumps({"baselineReproduced":True,"tests":f"{tests}/7","candidateSha256":hashlib.sha256(text.encode()).hexdigest(),"repositoryWrites":0,"independentHumanApproval":False,"frameworkRuntimeVerified":False}))
if __name__=="__main__":main()
