"""Read-only machine evidence reviewer. Never substitutes for independent AI/human code review."""
import hashlib
import io
import json
import os
import re
import subprocess
import urllib.error
import urllib.request
import urllib.parse
import zipfile
from pathlib import Path, PurePosixPath

REPO = "jbmeadows26/Model-Gateway"
SOURCE = "7be7f1d90a327891e02503f9baf0dcb90ec4d896"
LEASE_HEAD = "10e569c69c29bd53cfa62b8cbd13cd200576f8eb"
RESOURCE = "0a954c03512ff140368130615a8f41e5c8ef205e"
NATIVE, LEASE = 48497536320, 48510518292
WORKER = "8336aabf764cb08c818555a2fd2545e4fed10837146de927564875c93b3c4f83"
MODEL = "onnx-community/Florence-2-base-ft"
REVISION = "e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f"
ENGINES = ("chromium", "firefox", "webkit")
ARTIFACTS = {
 "advanced-pdf-ocr-firefox-mixed": (16379485038,"3634e58a9e4da4b85abfb70c0fb3b19d17c17e78ada566cbb3b6da7c2c9d20ac"),
 "advanced-pdf-ocr-firefox-scan": (16379460083,"6b822b6a161cfeae2fefdd383630f449acfed44e89476b58e67981dea2a856a4"),
 "advanced-pdf-ocr-webkit-mixed": (16379315760,"118900c4e6e327e3b34b8222b44cff75579bb01716382577e1c6447eb39f752b"),
 "advanced-pdf-chromium": (16379175317,"3db403e978d89863f5a17f58dec671de68feef1c610bb4594bed8f018585eff0"),
 "advanced-pdf-ocr-chromium-mixed": (16378890182,"3cb8c9e82f5f589faf1964a42867046cd08fc7421395a7eddbd8aeee9e85b6ab"),
 "advanced-pdf-ocr-chromium-scan": (16378645287,"45ef7c4ad191fe64dc08e65534f0509b93a965cbab3666b98c48035c02331116"),
 "advanced-pdf-firefox": (16378495807,"4a1bfb8726a42022a9d52ccfc20351d0dff692a4d310edd26ae4ba0b9ee64721"),
 "advanced-pdf-webkit": (16378115909,"049047c343c875f368d03efdc98cc6def3f1d1e91f4e989aa24b8ece7ea07662"),
 "advanced-pdf-ocr-webkit-scan": (16376499994,"7a070b5cd657117b20b9fdccec4351d53c063ee323d2026552473dce0569754f"),
 "pdf-cross-tab-lease-qa": (16384219947,"470bdc663fe02513b40b9856c83bfb8ff63e150d2fcc19e9f4e97b9abf4a6506")
}
def require(test, label):
    if not test: raise ValueError(label)
def sha(x):
    return isinstance(x,str) and re.fullmatch(r"[0-9a-f]{64}",x) is not None
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
opener=urllib.request.build_opener(NoRedirect())
def api(path,archive=False):
    req=urllib.request.Request("https://api.github.com/repos/"+REPO+path,headers={
        "Authorization":"Bearer "+os.environ["GH_TOKEN"],"Accept":"application/vnd.github+json",
        "X-GitHub-Api-Version":"2022-11-28","User-Agent":"eg-evidence-review"})
    try:
        with opener.open(req,timeout=30) as res:
            require(not archive,"expected archive redirect")
            return json.loads(res.read(4_000_001))
    except urllib.error.HTTPError as e:
        if not archive or e.code not in (302,303,307): raise
        url=e.headers["Location"]; e.close()
        require(urllib.parse.urlsplit(url).scheme=="https","archive HTTPS required")
        # No GitHub authorization header is attached to the storage request.
        with urllib.request.urlopen(urllib.request.Request(url),timeout=30) as res:
            data=res.read(1_000_001)
        require(len(data)<=1_000_000,"archive size limit")
        return data
def check_run(run,head,names):
    r=api(f"/actions/runs/{run}")
    require(r["head_sha"]==head and r["status"]=="completed" and r["conclusion"]=="success" and r["run_attempt"]==1,"run identity")
    require(r["head_branch"]=="engineering/advanced-pdf-processing","run branch")
    jobs=api(f"/actions/runs/{run}/attempts/1/jobs?per_page=100")
    require(jobs["total_count"]==len(names),"job count")
    require({j["name"] for j in jobs["jobs"]}==set(names),"job names")
    require(all(j["conclusion"]=="success" and j["status"]=="completed" and j["head_sha"]==head for j in jobs["jobs"]),"job outcomes")
    return {j["name"]:j["id"] for j in jobs["jobs"]}
def archives(run,names):
    a=api(f"/actions/runs/{run}/artifacts?per_page=100")
    require(a["total_count"]==len(names) and {x["name"] for x in a["artifacts"]}==set(names),"artifact inventory")
    result={}
    for x in a["artifacts"]:
        name=x["name"]; aid,digest=ARTIFACTS[name]
        require(x["id"]==aid and x["digest"]=="sha256:"+digest and not x["expired"],"artifact metadata "+name)
        raw=api(f"/actions/artifacts/{aid}/zip",True)
        require(hashlib.sha256(raw).hexdigest()==digest,"archive hash "+name)
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            files=[i for i in z.infolist() if not i.is_dir()]
            require(1<=len(files)<=10 and sum(i.file_size for i in files)<=1_000_000,"archive bounds")
            records={}
            for i in files:
                p=PurePosixPath(i.filename)
                require(not p.is_absolute() and ".." not in p.parts and p.suffix==".json" and p.name not in records,"archive path")
                records[p.name]=json.loads(z.read(i))
            result[name]=records
    return result
PARSER = {
 "two-pages":["HELLO LOCAL","SECOND PAGE"],"blank-page":["","TEXT"],"rotated":["ROTATED"],
 "inert-action":["INERT"],"malformed":"parser-rejected","page-limit":"page-limit","cancel":"cancelled",
 "recovery":["RECOVERED"],"image-only":[""],"mixed":["TEXT","MIXED",""],"rotated-image":[""]
}
RASTERS={"image-only":[1],"mixed":[2,3],"rotated-image":[1]}
def verify_parser(x,engine):
    require(x["sha"]==SOURCE and x["engine"]==engine and x["scope"]=="pdf-parser-candidate-not-inference" and x["passed"] is True and x["external"]==[],"parser header")
    require(len(x["results"])==11 and {r["id"] for r in x["results"]}==set(PARSER),"parser fixtures")
    require(x["assets"]["/pdf.worker.mjs"]==WORKER,"parser worker digest")
    for r in x["results"]:
        k=r["id"]; expected=PARSER[k]; out=r["out"]
        if isinstance(expected,str):
            require(out["error"]==expected,"parser negative "+k); continue
        p=out["result"]; pages=p["pages"]
        require(sha(p["sha256"]) and ["".join(s["text"] for s in q["spans"]) for q in pages]==expected,"parser text "+k)
        require([q["number"] for q in pages]==list(range(1,len(expected)+1)) and len(out["progress"])==len(expected),"parser pagination")
        if k in ("rotated","rotated-image"): require(pages[0]["rotation"]==90,"rotation")
        if k=="blank-page": require(pages[0]["classification"]=="needs-ocr-or-empty","blank")
        if k in RASTERS:
            require([r["page"] for r in out["rasters"]]==RASTERS[k],"raster selection")
            for r in out["rasters"]:
                require(r["documentSha256"]==p["sha256"] and sha(r["imageSha256"]) and 0<r["width"]*r["height"]<=1048576 and r["bytes"]>0 and r["colored"]>0 and r["ocr"]=="not-run","raster identity")
def verify_ocr(x,engine,kind):
    require(x["sha"]==SOURCE and x["engine"]==engine and x["passed"] is True and x["scope"]=="actual-pdf-raster-to-native-ocr-narrow-fixtures","OCR header")
    require(x["model"]==MODEL and x["revision"]==REVISION and x["runtime"]=="3.8.1","OCR model")
    require(x["outbound"]==[] and x["localRequestFailures"]==[] and x["ocrRuntimePreloaded"] is True,"OCR isolation")
    w=x["offlineWorker"]
    require(w["sha256"]==WORKER and w["source"]=="installed-cache" and w["transport"]==("same-origin-cache-url" if engine=="webkit" else "verified-blob"),"worker transport")
    require(len(x["cases"])==1,"OCR case count")
    c=x["cases"][0]; expected=dict(zip(("item","tax","total"),("20","5","25") if kind=="scan" else ("30","7","39")))
    require(c["id"]==kind and c["expected"]==expected and sha(c["pdfSha256"]) and sha(c["sourcePixelsSha256"]),"OCR fixture")
    o=c["out"]; p=o["result"]; page=1 if kind=="scan" else 2
    require(o["seen"]==1 and p["documentSha256"]==c["pdfSha256"] and p["complete"] is False and p["qualityCertified"] is False,"OCR result scope")
    require(len(p["pages"])==page,"OCR page count")
    if kind=="mixed":
        require(p["pages"][0]["status"]=="text-layer-only" and "".join(s["text"] for s in p["pages"][0]["textSpans"])=="COVER","mixed text")
    row=p["pages"][-1]; o=row["ocr"]
    require(row["status"]=="ocr-unverified" and o["page"]==page and o["documentSha256"]==c["pdfSha256"] and o["model"]==MODEL and o["revision"]==REVISION and o["verified"] is False,"OCR page provenance")
    require(sha(o["imageSha256"]) and sha(o["pixelSha256"]) and 0<o["width"]*o["height"]<=1048576,"OCR image identity")
    m=re.fullmatch(r"ITEM\s*:?\s*(\d{1,6})\s*TAX\s*:?\s*(\d{1,6})\s*TOTAL\s*:?\s*(\d{1,6})",o["raw"].strip(),re.I)
    require(m and dict(zip(("item","tax","total"),m.groups()))==expected and o["observed"]["fields"]==expected and o["observed"]["verified"] is False,"raw OCR digits")
def verify_lease(x):
    require(x["head"]==LEASE_HEAD and x["sourceHead"]==SOURCE and x["resourceHead"]==RESOURCE and x["passed"] is True and x["unexpectedRequests"]==[],"lease header")
    require(x["sourceBlobs"]=={"/ingest.mjs":"eec4ba47e340cc41b7b41e65bd806afa7be11127","/owned-parser.mjs":"ac72c28e1f8fb5c3d2e874b3a29e76fbcf2c1cb8","/ocr-pipeline.mjs":"fa19de38eabd047e3bd779975c7e7415ef6f82bb","/lease.mjs":"15656b66c87a6748649b9f515c97c61b42c02cca"},"lease source blobs")
    require([r["id"] for r in x["cases"]]==["cancel-and-disposal-barrier","quarantine-and-close-recovery"],"lease cases")
    for r in x["cases"]:
        require(r["passed"] is True and r["before"]["state"]["beats"]>0 and r["afterAbort"]["locks"]=={"held":1,"pending":1} and r["secondBeforeRelease"]["state"]["created"]==0,"lease isolation")
        a=r["afterAbort"]; f=r["secondFinal"]; s=f["state"]
        require(f["released"] is True and f["locks"]=={"held":0,"pending":0} and s["created"]==s["terminated"]==s["revoked"]==1 and s["result"]=="text-layer-only" and s["error"] is None,"lease recovery")
        if r["id"]=="cancel-and-disposal-barrier":
            require(a["released"] is True and a["state"]["terminated"]==a["state"]["revoked"]==1 and a["state"]["finished"] is False,"disposal barrier")
            e=r["firstFinal"]["state"]
            require(e["errorName"]=="AbortError" and e["errorCode"]==20 and e["isAbortReason"] is True and "result" not in e,"abort identity")
        else:
            require(a["released"] is False and a["state"]["terminated"]==0 and "quarantin" in a["state"]["error"].lower(),"quarantine")
def main():
    report={"schema":"eg.pdf.machine-evidence-review.v1","reviewHead":os.environ["GITHUB_SHA"],"sourceHead":SOURCE,"leaseHead":LEASE_HEAD,"decision":"BLOCKED","independentAIReview":False,"releaseApproved":False,"checks":[]}
    try:
        git=lambda *args:subprocess.check_output(["git",*args],text=True,timeout=30).strip()
        require(git("rev-parse","HEAD")==report["reviewHead"],"review checkout")
        git("merge-base","--is-ancestor",SOURCE,LEASE_HEAD)
        git("merge-base","--is-ancestor",LEASE_HEAD,report["reviewHead"])
        require(set(git("diff","--name-only",SOURCE,report["reviewHead"]).splitlines())=={
          "engineering/qa/advanced-pdf-lease.browser.mjs",".github/workflows/advanced-pdf-lease-qa.yml",
          "engineering/qa/pdf-evidence-review.py",".github/workflows/pdf-evidence-review.yml"},"non-QA source changes")
        report["jobs"]=check_run(NATIVE,SOURCE,["admission"]+[f"browser ({e})" for e in ENGINES]+[f"native-pdf-ocr ({e}, {c})" for e in ENGINES for c in ("scan","mixed")])
        report["leaseJobs"]=check_run(LEASE,LEASE_HEAD,["cross-tab"])
        native=archives(NATIVE,[n for n in ARTIFACTS if n!="pdf-cross-tab-lease-qa"])
        lease=archives(LEASE,["pdf-cross-tab-lease-qa"])
        for e in ENGINES:
            verify_parser(native["advanced-pdf-"+e][e+".json"],e)
            report["checks"].append({"engine":e,"parserCases":11})
            for c in ("scan","mixed"):
                verify_ocr(native[f"advanced-pdf-ocr-{e}-{c}"][f"{e}-{c}.json"],e,c)
                report["checks"].append({"engine":e,"ocr":c})
        verify_lease(lease["pdf-cross-tab-lease-qa"]["result.json"])
        report["checks"].append({"crossTabCases":2})
        report["verifiedArchives"]=10
        report["decision"]="PASS_MACHINE_EVIDENCE_ONLY"
    except Exception as e:
        # Never print authenticated request URLs, signed archive links or response bodies.
        report["failure"]=str(e) if isinstance(e,ValueError) else type(e).__name__
        raise SystemExit(1)
    finally:
        Path("pdf-evidence-review").mkdir(exist_ok=True)
        text=json.dumps(report,indent=2)
        Path("pdf-evidence-review/result.json").write_text(text+"\n")
        print(text)
if __name__=="__main__": main()
