"""Recompute frozen specialist fixture outcomes from recorded outputs."""
import math, re
REFERENCE = "And so my fellow Americans ask not what your country can do for you ask what you can do for your country"
FIXTURE_SHA = "aa81c2552465568567e670f3823117e633900d16bd6202346a72f3c8464c74c8"
FIXTURE_URL = "https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/47434bbc0cc31505529ab99fd92112b67df3e38e/jfk.wav"

def req(ok, message):
    if not ok:
        raise ValueError(message)

def number(x):
    return type(x) in (int,float) and math.isfinite(x)

def score(x):
    return number(x) and 0 <= x <= 1

def sha(x):
    return isinstance(x,str) and bool(re.fullmatch("[a-f0-9]{64}",x))

def dims(case):
    req(all(type(case.get(k)) is int and 0 < case[k] <= 512 for k in ("width","height")),
        "invalid image dimensions")

def wer(reference, actual):
    def tokens(s):
        return re.sub(r"[^a-z0-9\s]", " ", s.lower()).split()
    a,b=tokens(reference),tokens(actual)
    prev=list(range(len(b)+1))
    for i,x in enumerate(a,1):
        cur=[i]
        for j,y in enumerate(b,1):
            cur.append(min(prev[j]+1,cur[-1]+1,prev[j-1]+(x!=y)))
        prev=cur
    return prev[-1]/len(a)

def check_record(row, contract):
    for flag in contract.get("flags",[]):
        req(row.get(flag) is True,"required negative or document gate missing")
    kind=contract.get("kind")
    if kind=="speech":
        f=row.get("fixture",{})
        req(f.get("sha256")==FIXTURE_SHA and f.get("source")==FIXTURE_URL and f.get("maxWER")==0.2,
            "speech fixture provenance mismatch")
    if kind=="ocr":
        expected={"document-valid":(20,5,25,"MATCH"),"document-invalid":(20,5,35,"MISMATCH")}
        docs=row.get("documents")
        req(isinstance(docs,list) and len(docs)==2,"document fixtures missing")
        seen=set()
        hashes=set()
        for d in docs:
            cid=d.get("id")
            req(cid in expected and cid not in seen,"document fixture mismatch")
            seen.add(cid)
            item,tax,total,decision=expected[cid]
            ans=d.get("answer")
            req(isinstance(ans,str) and len(ans)<=256,"document answer missing")
            m=re.fullmatch(r"ITEM\s*:?\s*(\d{1,6})\s*TAX\s*:?\s*(\d{1,6})\s*TOTAL\s*:?\s*(\d{1,6})",ans.strip(),re.I|re.ASCII)
            req(m is not None and tuple(map(int,m.groups()))==(item,tax,total),"document OCR mismatch")
            exp=dict(item=item,tax=tax,total=total,decision=decision)
            req(d.get("expected")==exp and d.get("extracted")==dict(exp,computedTotal=item+tax)
                and decision==("MATCH" if item+tax==total else "MISMATCH")
                and d.get("correct") is True and "error" not in d,"document arithmetic mismatch")
            digest=d.get("imageSha256")
            req(sha(digest) and digest not in hashes and type(d.get("imageBytes")) is int and d["imageBytes"]>0,
                "invalid document image provenance")
            hashes.add(digest)

def check_case(case, expected, contract):
    kind=contract["kind"]
    req(case.get("correct") is True,"failed fixture")
    if kind=="ner":
        raw=case.get("raw")
        req(isinstance(raw,list),"NER output missing")
        observed=[]
        for x in raw:
            tag=x.get("entity")
            req(isinstance(x.get("word"),str) and score(x.get("score")) and
                isinstance(tag,str) and re.fullmatch(r"[BI]-(PER|LOC|ORG|MISC)",tag),"invalid NER record")
            observed.append([x["word"],tag[2:]])
        req(observed==expected and case.get("expected")==expected and case.get("observed")==observed,
            "NER fixture mismatch")
    elif kind=="classification":
        raw=case.get("raw")
        labels=set(contract["cases"].values())
        req(isinstance(raw,list) and len(raw)==len(labels) and
            all(isinstance(x.get("label"),str) and score(x.get("score")) for x in raw)
            and {x["label"] for x in raw}==labels
            and abs(sum(x["score"] for x in raw)-1)<0.001,"classification distribution mismatch")
        ranked=sorted(raw,key=lambda x:-x["score"])
        req(ranked[0]["label"]==expected and ranked[0]["score"]>ranked[1]["score"] and
            case.get("expected")==expected,"classification gate failed")
        if contract["candidate"]=="docornot-private-classification":
            dims(case)
        else:
            req(case.get("observed")==expected,"classification observation mismatch")
    elif kind in ("vision","ocr"):
        ans=case.get("answer")
        req(isinstance(ans,str),"image output missing")
        normalized=re.sub(r"[.!]$","",ans.strip().lower()) if kind=="vision" else " ".join(ans.strip().upper().split())
        req(normalized==expected and case.get("expected")==expected,"image fixture failed")
        dims(case)
    elif kind=="speech":
        transcript=case.get("transcript")
        req(isinstance(transcript,str),"transcript missing")
        if expected=="speech":
            actual=wer(REFERENCE,transcript)
            req(case.get("reference")==REFERENCE and number(case.get("wordErrorRate"))
                and abs(case["wordErrorRate"]-actual)<1e-12 and actual<=0.2
                and type(case.get("samples")) is int and 4000<case["samples"]<=480000,"speech WER gate failed")
        else:
            req(not transcript.strip() and case.get("samples")==32000 and sha(case.get("sha256")),
                "non-speech control failed")
    else:
        raise ValueError("unsupported adapter")
