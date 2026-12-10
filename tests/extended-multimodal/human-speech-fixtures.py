"""Prepare frozen real human speech cases before any model runs.
Source: LibriSpeech SLR12, Panayotov et al., CC BY 4.0, LibriVox read speech.
Three predetermined utterances, plus an explicitly modified two-speaker sequence.
No customer data, synthetic speech, model-generated reference, or dependency install.
"""
import hashlib, json, pathlib, re, subprocess, tarfile, tempfile, urllib.request, wave
from pathlib import Path
SOURCE="https://openslr.trmal.net/resources/12/test-clean.tar.gz"
MD5="32fa31d27d2e1cad72775fee3f4849a9" # official https://www.openslr.org/resources/12/md5sum.txt
# Frozen selection, not conditioned on Moonshine output. Reference text comes only
# from the matching official transcript member in the checksum-pinned archive.
IDS=("260-123286-0000","1221-135766-0002","672-122797-0000")
OUT=Path("human-speech-fixtures")
OUT.mkdir(exist_ok=False)
def digest(p,kind="sha256"):
    h=hashlib.new(kind)
    with open(p,"rb") as f:
        for b in iter(lambda:f.read(1024*1024),b""): h.update(b)
    return h.hexdigest()
def read_wave(p):
    with wave.open(str(p),"rb") as w:
        assert w.getnchannels()==1 and w.getsampwidth()==2 and w.getframerate()==16000 and w.getcomptype()=="NONE"
        n=w.getnframes();assert 4000<=n<=480000
        pcm=w.readframes(n);assert len(pcm)==2*n
        return pcm,n
def row(p,id,ref,speakers,source_hashes,modified):
    _,n=read_wave(p)
    return dict(id=id,file=p.name,reference=ref,speakers=speakers,sourceSHA256=source_hashes,sha256=digest(p),bytes=p.stat().st_size,samples=n,modified=modified,maxWER=.2,maxCER=.15)
with tempfile.TemporaryDirectory() as tmp:
    d=Path(tmp);archive=d/"test-clean.tar.gz"
    h=hashlib.md5();sha=hashlib.sha256();size=0
    req=urllib.request.Request(SOURCE,headers={"User-Agent":"ElephantGateway-local-ASR-evaluation/1"})
    with urllib.request.urlopen(req,timeout=60) as r, archive.open("xb") as f:
        assert r.geturl().startswith("https://")
        while True:
            b=r.read(1024*1024)
            if not b:break
            size+=len(b);assert size<=400*1024*1024
            f.write(b);h.update(b);sha.update(b)
    assert h.hexdigest()==MD5,"Publisher archive checksum mismatch"
    archive_sha=sha.hexdigest()
    wanted={}
    for id in IDS:
        speaker,chapter,_=id.split("-");prefix=f"LibriSpeech/test-clean/{speaker}/{chapter}/"
        wanted[prefix+id+".flac"]=id+".flac"
        wanted[prefix+speaker+"-"+chapter+".trans.txt"]=speaker+"-"+chapter+".trans.txt"
    seen=set()
    with tarfile.open(archive,"r|gz") as t:
        for m in t:
            if m.name not in wanted:continue
            assert m.isfile() and m.name not in seen and 0<m.size<=4*1024*1024
            f=t.extractfile(m);assert f is not None
            data=f.read(m.size+1);assert len(data)==m.size
            (d/wanted[m.name]).write_bytes(data);seen.add(m.name)
    assert seen==set(wanted)
    cases=[]
    for id in IDS:
        speaker,chapter,_=id.split("-")
        matches=[line[len(id)+1:] for line in (d/(speaker+"-"+chapter+".trans.txt")).read_text().splitlines() if line.startswith(id+" ")]
        assert len(matches)==1 and 8<=len(matches[0].split())<=20
        assert re.fullmatch(r"[A-Z0-9 ']+",matches[0])
        source=d/(id+".flac");p=OUT/(id+".wav")
        subprocess.run(["ffmpeg","-nostdin","-v","error","-i",str(source),"-map","0:a:0","-ac","1","-ar","16000","-c:a","pcm_s16le","-map_metadata","-1",str(p)],check=True,timeout=30)
        cases.append(row(p,id,matches[0],[speaker],[digest(source)],"lossless PCM16 WAV conversion, no trimming"))
    # Two distinct speakers in order, separated by 500 ms of zero PCM.
    a,b=cases[0],cases[1];pa,_=read_wave(OUT/a["file"]);pb,_=read_wave(OUT/b["file"])
    mixed=OUT/"two-speaker-sequential.wav"
    with wave.open(str(mixed),"wb") as w:
        w.setnchannels(1);w.setsampwidth(2);w.setframerate(16000);w.writeframes(pa+b"\0"*16000+pb)
    cases.append(row(mixed,"two-speaker-sequential",a["reference"]+" "+b["reference"],a["speakers"]+b["speakers"],a["sourceSHA256"]+b["sourceSHA256"],"concatenated distinct speakers with 500ms silence; no overlapping speech"))
    receipt={"schema":"eg.human-speech-fixtures.v1","source":"LibriSpeech test-clean (SLR12), https://www.openslr.org/12","archiveUrl":SOURCE,"publisherMD5":MD5,"archiveSHA256":archive_sha,"archiveBytes":size,"license":"CC BY 4.0","licenseUrl":"https://creativecommons.org/licenses/by/4.0/","attribution":"Vassil Panayotov, Guoguo Chen, Daniel Povey, Sanjeev Khudanpur, LibriSpeech (ICASSP 2015); LibriVox narrators","cases":cases}
    (OUT/"manifest.json").write_text(json.dumps(receipt,indent=2)+"\n")
    print(json.dumps({"schema":receipt["schema"],"archiveSHA256":archive_sha,"cases":[{k:v for k,v in c.items() if k!="reference"} for c in cases]}))
