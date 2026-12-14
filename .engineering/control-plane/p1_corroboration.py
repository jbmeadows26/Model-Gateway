"""Re-authenticate the preserved engineering candidate. No inference."""
import json, os, subprocess, zipfile
from pathlib import Path
import stage4_assignment as s
from stage4_role_flow import api, metadata, planned, scope, quota_gate, BASE, bounded
HEAD="3f12378245505b3cae3a58e9cd4ebe4a7f36d58c"
RUN=49227254942
PRODUCER=151442552160
CONSUMER=151443093564
ART=16723850574
CONSUMER_ART=16723955452
ARCHIVE="8e1b8c194abed632b94777a260ae5d9cf9ab0a24c8917f294aaf703bc7c3185e"
CONSUMER_SHA="3ea7b44c526cc89d3e5a35e576138f649f32cfc7436e92b2e67e4b26e92680c2"
CANDIDATE="8da0350936f4a0a0943dd9e4ad93a4bd943551f0dadd68e377e6bf19410a0de5"
CHALLENGE="8b3fc95bb0eca199096d7d650631dcf88ac162acd949231644f879f522b3f579"

def download(aid,sha,dest):
    subprocess.run(["curl","--fail","--silent","--show-error","--location","--proto","=https",
                    "--proto-redir","=https","--max-time","90","--max-filesize","16000000",
                    "-H","Authorization: Bearer "+os.environ["GH_TOKEN"],
                    "-H","Accept: application/vnd.github+json",BASE+"artifacts/"+str(aid)+"/zip","-o",str(dest)],check=True)
    raw=bounded(dest,16_000_000)
    s.require(s.digest(raw)==sha)
    return raw

def main():
    head,run=scope()
    quota_gate(minimum=320)
    meta,jobs=metadata(RUN)
    p=planned("multi-model",HEAD,CHALLENGE)
    a=p["assignment"]
    expected={"run":RUN,"job":PRODUCER,"head":HEAD,"attempt":1}
    listing=api("runs/"+str(RUN)+"/artifacts?per_page=100")
    artifact=api("artifacts/"+str(ART))
    ca=api("artifacts/"+str(CONSUMER_ART))
    consumers=[j for j in jobs["jobs"] if j["id"]==CONSUMER and j["name"]=="stage4-authenticate (multi-model)"]
    s.require(len(consumers)==1 and consumers[0]["status"]=="completed" and consumers[0]["conclusion"]=="success")
    for name in ("Authenticate immutable role artifact from separate trusted runner","Upload authenticated role evidence"):
        s.require([x["conclusion"] for x in consumers[0]["steps"] if x["name"]==name]==["success"])
    s.require(ca["id"]==CONSUMER_ART and ca["name"]=="stage4-consumer-multi-model" and ca["expired"] is False and ca["digest"]=="sha256:"+CONSUMER_SHA)
    wr=ca["workflow_run"]
    s.require(wr["id"]==RUN and wr["head_sha"]==HEAD and wr["repository_id"]==wr["head_repository_id"]==s.REPO_ID)
    hits=[x for x in listing["artifacts"] if x["id"]==CONSUMER_ART]
    s.require(len(hits)==1 and hits[0]["digest"]==ca["digest"] and hits[0]["expired"] is False)
    root=Path("/tmp/eg94-p1/input");root.mkdir(parents=True,exist_ok=False)
    raw=download(ART,ARCHIVE,root/"producer.zip")
    download(CONSUMER_ART,CONSUMER_SHA,root/"consumer.zip")
    receipt=s.enroll(a,expected,CHALLENGE,s.canonical(p["contract"]),meta,jobs,artifact,listing,ART,ARCHIVE,raw)
    with zipfile.ZipFile(root/"consumer.zip") as z:
        infos=z.infolist()
        s.require(len(infos)==1 and infos[0].filename=="role-consumer.json" and 0<infos[0].file_size<=65536)
        consumer=json.loads(z.read(infos[0]))
    s.require(consumer["authenticated"] is True and consumer["receipt"]==receipt and consumer["assignment"]==a
              and consumer["independentAcceptance"] is False and consumer["parityCredit"]==0)
    with zipfile.ZipFile(root/"producer.zip") as z:
        candidate=z.read("candidate.bin");result=json.loads(z.read("result.json"))
    s.require(s.digest(candidate)==receipt["candidateSha256"]==CANDIDATE and len(candidate)<=4096)
    s.require(result["model"]=="onnx-community/Qwen2.5-Coder-1.5B-Instruct"
              and result["revision"]=="774cc908b6c2be23bc4e8d4e401e4f8b8fba7daf"
              and result["nativeInference"] is True and result["historicalReplay"] is False
              and result["rawCandidateSha256"]==CANDIDATE and result["contractBound"]==160)
    s.require(result["typed"]=={"status":"OBSERVED","contract":"TEXT","observations":[True]*16,"verdict":"YES","authorization":"BLOCKED"})
    (root/"candidate.bin").write_bytes(candidate)
    (root/"binding.json").write_bytes(s.canonical({"originalReceipt":receipt,"originalConsumerArtifact":CONSUMER_ART,
          "originalConsumerSha256":CONSUMER_SHA,"originalResult":result,"qualificationHead":head,"run":run}))
    print("P1 QWEN ARTIFACT REAUTHENTICATED:",json.dumps({"artifact":ART,"consumerArtifact":CONSUMER_ART,"candidateSha256":CANDIDATE,"typedObservations":16,"newCoderInference":False}))
if __name__=="__main__":main()
