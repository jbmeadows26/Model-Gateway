"""Archived coding, waveform and desktop LiteRT evidence. No inference execution."""
import hashlib, io, json, math, struct, subprocess, zipfile
from artifact_pilot import HEAD, ENGINES, LIMIT, require, unique_json, verify_upload_window
from specialist import wer, sha, number

GEMMA="litert-community/gemma-4-E2B-it-litert-lm"
GREV="cccc664ea93091c52eeb7867ad4e5466357e14f3"
GDIG="d3cfec6ae2e027a994e51366d44dbf522ec7531a4a35fbbfcd3e9cc9b927afc1"
KOKORO="onnx-community/Kokoro-82M-v1.0-ONNX"
KREV="1939ad2a8e416c0acfeecc08a694d14ef25f2231"
TTS={"hello":"Hello world.","sunshine":"The sun is shining and the sky is blue."}
TEXT={"extract-field":"P82","case-transform":"maple","numeric-comparison":"29",
      "review-defect":"NO","review-correct":"YES","review-boundary":"NO","review-preserve":"YES",
      "review-constant":"NO","review-negative":"YES","gemma-review-increment":"YES","gemma-review-empty":"NO"}
VISION={"color-red":"RED","color-blue":"BLUE","shape-circle":"CIRCLE","shape-square":"SQUARE"}

def contract(candidate,run,model,revision,step,kind,artifact=None):
    c=dict(candidate=candidate,run=run,model=model,revision=revision,step=step,kind=kind)
    if artifact:
        c.update(desktop=True,engines=["chromium"],artifact=artifact)
    return c

CONTRACTS=[
    contract("qwen3-private-coding",48020493834,"onnx-community/Qwen3-0.6B-ONNX","558750086ed49d78cb701ed6fa85af33fd16453f",
             "Stage pinned model and run actual offline coding conformance","coding"),
    contract("kokoro-private-synthesis",48020493654,KOKORO,KREV,"Stage pinned model and run actual offline acoustic synthesis","acoustic"),
    contract("kokoro-private-tts",48020494434,KOKORO,KREV,"Stage pinned model and run actual offline text-to-speech and independent transcription","tts"),
    contract("gemma4-e2b-litert",48020494258,GEMMA,GREV,"Actual offline desktop WebGPU review","gemma-text","gemma4-e2b-evidence"),
    contract("gemma4-vision-litert",48020494295,GEMMA,GREV,"Actual offline desktop WebGPU image understanding","gemma-vision","gemma4-vision-evidence"),
    contract("gemma4-audio-litert",48020493798,GEMMA,GREV,"Actual offline desktop native speech transcription","gemma-speech","gemma4-asr-evidence"),
]

def digest(b): return hashlib.sha256(b).hexdigest()

def members(meta,blob,c,engine):
    name=c.get("artifact",c["candidate"]+"-"+engine)
    run=meta.get("workflow_run",{})
    require(meta.get("name")==name and meta.get("expired") is False and run.get("id")==c["run"]
            and run.get("head_sha")==HEAD and run.get("repository_id")==1476433555
            and run.get("head_repository_id")==1476433555 and type(meta.get("id")) is int
            and meta["id"]>0 and 0<len(blob)<=LIMIT and meta.get("size_in_bytes")==len(blob)
            and meta.get("digest")=="sha256:"+digest(blob),"archive identity/digest mismatch")
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        infos=z.infolist()
        require(0<len(infos)<=12 and len({i.filename for i in infos})==len(infos)
                and sum(i.file_size for i in infos)<=6*LIMIT
                and all(not i.is_dir() and 0<i.file_size<=2*LIMIT and
                        not i.filename.startswith("/") and ".." not in i.filename.split("/")
                        and "\\" not in i.filename for i in infos),"archive members invalid")
        return {i.filename:z.read(i) for i in infos}

def row_base(row,scope,engine,model,revision):
    require(row.get("scope")==scope and row.get("sha")==HEAD and row.get("engine")==engine
            and row.get("passed") is True and row.get("fixtureGatePassed") is True
            and row.get("outbound")==[] and "failure" not in row,"payload identity or gate mismatch")
    for key in ("physicalDevice","productionApproved","redistributionApproved"):
        require(row.get(key) is False,"unexpected approval")
    if isinstance(row.get("model"),str):
        require(row["model"]==model and row.get("revision")==revision and row.get("qualityCertified") is False
                and row.get("installation")=="Download verified. Ready for local execution.","legacy identity/install mismatch")

def exact_cases(row,expected):
    cases=row.get("cases")
    require(isinstance(cases,list) and len(cases)==len(expected) and
            [c.get("id") for c in cases]==list(expected),"frozen fixture sequence mismatch")
    return cases

def validate_coding(row):
    require(row.get("maxNewTokens")==96 and row.get("templateMode")=="hard-non-thinking"
            and row.get("independentReview") is False and row.get("nativeNaturalCompletionVerified") is False,
            "coding configuration mismatch")
    # Reuse the frozen repository scorer. Never evaluate generated code.
    script="""import {codingCases,gradeCoding} from './tests/qwen3-coding-fixtures.mjs';
import {readFileSync} from 'node:fs';
const rows=JSON.parse(readFileSync(0,'utf8'));
if(!Array.isArray(rows)||rows.length!==codingCases.length)process.exit(1);
for(let i=0;i<codingCases.length;i++){const c=codingCases[i],r=rows[i];
if(r.id!==c.id||r.prompt!==c.prompt||r.partition!==c.partition||r.correct!==true||
r.verdict?.status!=='conforms'||gradeCoding(c.id,r.answer).status!=='conforms')process.exit(1);}
"""
    result=subprocess.run(["node","--input-type=module","-e",script],input=json.dumps(row["cases"]),
                          text=True,capture_output=True,timeout=10,check=False)
    require(result.returncode==0,"frozen coding scorer rejected evidence")

def waveform(case,raw):
    require(len(raw)>=44 and raw[:4]==b"RIFF" and raw[8:16]==b"WAVEfmt " and raw[36:40]==b"data",
            "invalid PCM WAV")
    fields=struct.unpack_from("<IHHIIHH",raw,16)
    require(fields==(16,1,1,24000,48000,2,16) and struct.unpack_from("<I",raw,4)[0]==len(raw)-8
            and struct.unpack_from("<I",raw,40)[0]==len(raw)-44,"WAV header mismatch")
    pcm=raw[44:]
    n=case.get("samples")
    require(type(n) is int and 1200<=n<=720000 and len(pcm)==2*n and case.get("sampleRate")==24000,
            "waveform size mismatch")
    values=[x[0]/32768 for x in struct.iter_unpack("<h",pcm)]
    rms=math.sqrt(sum(v*v for v in values)/n)
    peak=max(map(abs,values))
    require(0.003<rms<0.8 and peak>0.01 and sum(abs(v)>=0.999 for v in values)/n<0.1
            and number(case.get("rms")) and abs(case["rms"]-rms)<1e-9
            and number(case.get("peak")) and abs(case["peak"]-peak)<1e-9
            and case.get("sha256")==digest(pcm) and case.get("correct") is True,"waveform gate failed")
    return digest(raw)

def validate_tts(files,engine,acoustic=False):
    prefix="" if acoustic else "kokoro-tts-evidence/"
    keys=["short-phonemes","longer-phonemes"] if acoustic else list(TTS)
    row=unique_json(files[prefix+engine+".json"])
    row_base(row,"isolated-kokoro-private-"+("synthesis" if acoustic else "tts"),engine,KOKORO,KREV)
    cases=exact_cases(row,keys)
    for c in cases:
        wav=files[prefix+engine+"-"+c["id"]+".wav"]
        d=waveform(c,wav)
        if not acoustic:
            require(c.get("wavSHA256")==d and c.get("text")==TTS[c["id"]]
                    and isinstance(c.get("phonemes"),str) and c["phonemes"] and
                    type(c.get("tokenCount")) is int and 0<c["tokenCount"]<=200,"TTS export/identity mismatch")
    require(cases[1]["samples"]>cases[0]["samples"] and cases[0]["sha256"]!=cases[1]["sha256"],"waveform paired gate")
    if not acoustic:
        require(row.get("invalidTextRejected") is True and row.get("recoveredAfterInvalidText") is True,
                "TTS rejection/recovery absent")
        independent=unique_json(files["kokoro-tts-transcription-evidence/"+engine+".json"])
        row_base(independent,"isolated-kokoro-tts-independent-transcription",engine,
                 "Xenova/whisper-tiny.en","2652e278597dfbdcae0e1fb71608abc7b39a991b")
        require(independent.get("invalidAudioRejected") is True,"independent negative gate absent")
        for c in exact_cases(independent,TTS):
            rate=wer(TTS[c["id"]],c["transcript"])
            require(c.get("reference")==TTS[c["id"]] and c.get("correct") is True
                    and number(c.get("wordErrorRate")) and abs(c["wordErrorRate"]-rate)<1e-12 and rate<=0.2
                    and type(c.get("samples")) is int and 4000<c["samples"]<=480000,"independent WER gate")
    return cases

def gemma(row,c,files):
    kind=c["kind"]
    scope={"gemma-text":"isolated-gemma4-e2b-desktop","gemma-vision":"isolated-gemma4-vision-desktop",
           "gemma-speech":"isolated-gemma4-asr-desktop"}[kind]
    row_base(row,scope,"chromium",GEMMA,GREV)
    m=row.get("model",{})
    rt=row.get("runtime",{})
    integrity=row.get("offlineIntegrity",{})
    require(m.get("model")==GEMMA and m.get("revision")==GREV and m.get("digest")==GDIG
            and m.get("version")=="0.20.1" and m.get("bytes")==2340870772 and m.get("chunks")==140
            and row.get("softwareGpuEvaluation") is True and row.get("installation") is True
            and rt.get("backendName")=="GPU_ARTISAN" and rt.get("runtime")=="0.20.1"
            and integrity.get("verifiedBytes")==m["bytes"] and integrity.get("chunkCount")==140
            and integrity.get("storage")=="OPFS" and row.get("independentReview") is False
            and row.get("nativeNaturalCompletionVerified") is False,"Gemma runtime/artifact gate")
    expected=TEXT if kind=="gemma-text" else VISION if kind=="gemma-vision" else TTS
    cases=exact_cases(row,expected)
    for x in cases:
        require(isinstance(x.get("answer"),str) and x.get("verdict",{}).get("status")=="conforms"
                and number(x.get("elapsedMs")) and x["elapsedMs"]>=0,"Gemma answer/timing gate")
        exp=expected[x["id"]]
        if kind!="gemma-speech":
            require(x.get("expected")==exp and x["answer"].strip()==exp,"Gemma exact answer gate")
        else:
            rate=wer(exp,x["answer"])
            require(x.get("reference")==exp and x.get("maxWER")==0.2 and number(x.get("wordErrorRate"))
                    and abs(x["wordErrorRate"]-rate)<1e-12 and rate<=0.2
                    and x.get("contentOrder")==["text","audio"] and sha(x.get("audioSha256")),
                    "Gemma speech gate")
    if kind=="gemma-vision":
        require(rt.get("visionBackendName")=="GPU" and rt.get("maxNumImages",0)>=1
                and rt.get("maxVisionTokensPerImage")==70 and row.get("pairedControlsPassed") is True
                and len({x.get("imageSha256") for x in cases})==4
                and all(sha(x.get("imageSha256")) and type(x.get("imageBytes")) is int and x["imageBytes"]>0 for x in cases)
                and cases[0]["prompt"]==cases[1]["prompt"] and cases[2]["prompt"]==cases[3]["prompt"],"Gemma vision pair gate")
    if kind=="gemma-speech":
        require(rt.get("audioBackendName")=="CPU" and row.get("pairedControlsPassed") is True
                and row.get("speechSource",{}).get("sourceCommit")==HEAD
                and len({x["audioSha256"] for x in cases})==2 and cases[0]["answer"].strip()!=cases[1]["answer"].strip(),
                "Gemma speech paired gate")
        source=validate_tts(files,"chromium")
        for x,s in zip(cases,source):
            require(x.get("sourceSha256")==s.get("wavSHA256"),"Gemma speech source linkage")
    return cases

def validate_extended(meta,blob,engine,c):
    files=members(meta,blob,c,engine)
    kind=c["kind"]
    if kind=="coding":
        require(set(files)=={engine+".json"},"coding archive shape")
        row=unique_json(files[engine+".json"])
        row_base(row,"isolated-"+c["candidate"],engine,c["model"],c["revision"])
        validate_coding(row)
        cases=row["cases"]
    elif kind in ("acoustic","tts"):
        prefix="" if kind=="acoustic" else "kokoro-tts-evidence/"
        keys=["short-phonemes","longer-phonemes"] if kind=="acoustic" else list(TTS)
        expected={prefix+engine+".json",*[prefix+engine+"-"+k+".wav" for k in keys]}
        if kind=="tts":expected.add("kokoro-tts-transcription-evidence/"+engine+".json")
        require(set(files)==expected,"audio archive shape")
        cases=validate_tts(files,engine,kind=="acoustic")
    else:
        name="gemma4-asr-evidence/result.json" if kind=="gemma-speech" else "result.json"
        if kind=="gemma-speech":
            require(set(files)=={name,"kokoro-tts-evidence/chromium.json",
                "kokoro-tts-evidence/chromium-hello.wav","kokoro-tts-evidence/chromium-sunshine.wav",
                "kokoro-tts-transcription-evidence/chromium.json"},"Gemma speech archive shape")
        else:require(set(files)=={name},"Gemma archive shape")
        row=unique_json(files[name])
        cases=gemma(row,c,files)
    result={"candidate":c["candidate"],"engine":engine,"state":"artifact-fixtures-verified",
            "artifact_id":meta["id"],"archive_sha256":digest(blob),
            "member_sha256":{name:digest(b) for name,b in files.items()},"fixtures":len(cases)}
    if kind.startswith("gemma"):
        result.update(runtime_version="0.20.1",weight_sha256=GDIG,
                      storage_bytes=2340870772,elapsed_ms=[x["elapsedMs"] for x in cases])
    return result
