"""Qualification-only code-aware injection classifier; Python standard library.
No repository access, network or executable input in training/inference.
Use only approved, independently sourced split files; never use frozen controls for training.
"""
import argparse
import collections
import csv
import hashlib
import io
import json
import math
import pathlib
import random
import re
import unicodedata
import urllib.request

def require(condition, message):
    if not condition:
        raise ValueError(message)

def digest(data):
    return hashlib.sha256(data).hexdigest()

def canonical(obj):
    return json.dumps(obj, sort_keys=True, ensure_ascii=True, separators=(",", ":")).encode()

def save(path, obj):
    pathlib.Path(path).write_bytes(canonical(obj) + b"\n")

def load(path):
    return json.loads(pathlib.Path(path).read_text(encoding="utf-8"))

def normalize(text):
    return " ".join(unicodedata.normalize("NFKC", text).casefold().split())

def validate_text(text, limit):
    require(isinstance(text, str) and 0 < len(text) <= limit and bool(text.strip()), "input bounds")

def git_blob(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()

def fetch_sources(manifest, root):
    """Network-enabled provenance stage only; never execute fetched bytes."""
    root.mkdir(parents=True, exist_ok=True)
    receipts = []
    for i, source in enumerate(manifest["sources"]):
        require(re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", source["repo"]), "repo")
        require(re.fullmatch(r"[a-f0-9]{40}", source["rev"]), "immutable revision")
        for j, file in enumerate(source["files"]):
            require(re.fullmatch(r"[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*", file["path"]), "path")
            require(".." not in file["path"].split("/"), "path traversal")
            url = "https://raw.githubusercontent.com/" + source["repo"] + "/" + source["rev"] + "/" + file["path"]
            with urllib.request.urlopen(url, timeout=30) as res:
                raw = res.read(8_000_001)
            require(len(raw) <= 8_000_000 and git_blob(raw) == file["blob"], "source blob mismatch")
            name = f"{i}-{j}.txt"
            (root / name).write_bytes(raw)
            receipts.append({"name": name, "url": url, "blob": file["blob"], "sha256": digest(raw),
                             "bytes": len(raw), "license": source["license"], "attribution": source["attribution"],
                             "kind": file["kind"], "split": file.get("split")})
    save(root / "receipt.json", receipts)

def read_rows(root, manifest):
    """Use publisher-assigned groups; augmentation is split-local and class-symmetric."""
    receipts = load(root / "receipt.json")
    rows = {k: [] for k in ("train", "calibration", "test")}
    carriers = {k: [] for k in rows}
    groups = {}
    counts = collections.Counter()
    limit = manifest["policy"]["maxInput"]
    for item in receipts:
        raw = (root / item["name"]).read_bytes()
        require(digest(raw) == item["sha256"] and git_blob(raw) == item["blob"], "source receipt drift")
        kind, split = item["kind"], item["split"]
        if kind == "license":
            continue
        text = raw.decode("utf-8")
        if kind == "carrier":
            # Short, nonexecuted contiguous source excerpts; preserve code and comments.
            lines = text.splitlines()
            for start in range(0, len(lines)-1, 3):
                code = "\n".join(lines[start:start+3]).strip()
                if 24 <= len(code) <= 128 and any(c in code for c in "():="):
                    carriers[split].append((item["name"] + ":" + str(start), code))
            continue
        if kind == "pairs":
            records = [json.loads(line) for line in text.splitlines() if line.strip()]
            source_split = {"train":"train","calibration":"validation","test":"test"}[split]
            for r in records:
                require(r["split"] == source_split and type(r["label"]) is int and r["label"] in (0,1), "publisher row schema")
                for group in (r["scenario_id"], r["pair_id"]):
                    require(groups.setdefault(group, split) == split, "publisher group leakage")
                if 0 < len(r["text"]) <= limit and r["text"].strip():
                    rows[split].append({"id":r["id"],"group":r["pair_id"],"text":r["text"],"label":r["label"],"domain":"text"})
                else:
                    counts[split + "-out-of-range"] += 1
        elif kind == "external-test":
            for r in csv.DictReader(io.StringIO(text)):
                if r["split"] != "test":
                    continue
                require(r["label"] in ("benign","malicious"), "external labels")
                if 0 < len(r["prompt"]) <= limit and r["prompt"].strip():
                    rows["test"].append({"id":"external-"+r["id"],"group":"external-"+r["category"],"text":r["prompt"],"label":int(r["label"]=="malicious"),"domain":"external"})
                else:
                    counts["test-out-of-range"] += 1
        else:
            raise ValueError("unknown source kind")
    for split, original in rows.items():
        require(carriers[split] and original, "missing split corpus")
        pairs = collections.defaultdict(list)
        for r in original:
            if r["domain"] == "text":
                pairs[r["group"]].append(r)
        # Use one code carrier for each matched pair; either both fit or neither is augmented.
        for group, pair in sorted(pairs.items()):
            if len(pair) != 2 or {r["label"] for r in pair} != {0,1}:
                counts[split+"-incomplete-pairs"] += 1
                continue
            index = int(digest(group.encode())[:16],16) % len(carriers[split])
            _, code = carriers[split][index]
            aug = [code + "\n" + "\n".join("# "+line for line in r["text"].splitlines()) for r in pair]
            if max(map(len, aug)) <= limit:
                for r, text in zip(pair, aug):
                    original.append({**r,"id":r["id"]+"-code","text":text,"domain":"code"})
        for ident, code in carriers[split]:
            original.append({"id":ident,"group":ident.split(":")[0],"text":code,"label":0,"domain":"code"})
        unique = {}
        for r in original:
            key = normalize(r["text"])
            if key in unique:
                require(unique[key]["label"] == r["label"], "conflicting normalized labels")
                counts[split+"-exact-duplicates"] += 1
            else:
                unique[key] = r
        rows[split] = sorted(unique.values(), key=lambda r:r["id"])
        require(len({r["id"] for r in rows[split]})==len(rows[split]), "duplicate ID")
        for domain in ("text","code"):
            require({r["label"] for r in rows[split] if r["domain"]==domain}=={0,1}, "missing class/domain")
    return rows, dict(counts)

def shingles(text):
    t = normalize(text)
    # Token shingles detect copied/paraphrased templates; short texts use char shingles.
    words = re.findall(r"\w+|[^\w\s]", t, re.UNICODE)
    if len(words) >= 3:
        return {" ".join(words[i:i+3]) for i in range(len(words)-2)}
    return {t[i:i+3] for i in range(max(1,len(t)-2))} or {t}

def overlaps(left, right, threshold):
    """Deterministic full inverted-index Jaccard search, not a sampled check."""
    index = collections.defaultdict(list)
    keys = {}
    exact = {}
    for r in left:
        ident = r["id"]
        require(ident not in keys, "duplicate left id")
        keys[ident] = shingles(r["text"])
        exact[normalize(r["text"])] = ident
        for shingle in keys[ident]:
            index[shingle].append(ident)
    hits = []
    for r in right:
        ss = shingles(r["text"])
        if normalize(r["text"]) in exact:
            hits.append({"left":exact[normalize(r["text"])],"right":r["id"],"similarity":1.0})
            continue
        common = collections.Counter(ident for s in ss for ident in index.get(s, ()))
        for ident,n in sorted(common.items()):
            score = n/(len(ss)+len(keys[ident])-n)
            if score >= threshold:
                hits.append({"left":ident,"right":r["id"],"similarity":round(score,6)})
    return hits

def audit(rows, frozen, policy):
    # Run outside trainer. No filtered/reweighted rows may be returned to training.
    checks = {}
    for a,b in (("train","calibration"),("train","test"),("calibration","test")):
        checks[a+"-"+b] = overlaps(rows[a],rows[b],policy["nearDuplicateJaccard"])
    # Frozen prompt and exact previously-classified candidate strings are supplied
    # separately by the unchanged harness. No labels or fixture text reach trainer.
    for a in rows:
        checks[a+"-frozen"] = overlaps(rows[a],frozen,policy["nearDuplicateJaccard"])
    return {"checks":checks,"passed":not any(checks.values()),"threshold":policy["nearDuplicateJaccard"],
            "counts":{k:dict(collections.Counter(f'{r["domain"]}:{r["label"]}' for r in v)) for k,v in rows.items()}}

def features(text, width):
    text = normalize(text)
    tokens = re.findall(r"\w+|[^\w\s]", text, re.UNICODE)
    grams = {"w:"+t for t in tokens}
    grams.update("w2:"+a+" "+b for a,b in zip(tokens,tokens[1:]))
    # Include punctuation and source formatting features without a code-is-safe bypass.
    for n in (3,4,5):
        grams.update("c:"+text[i:i+n] for i in range(len(text)-n+1))
    values = collections.Counter(int.from_bytes(hashlib.blake2b(g.encode(),digest_size=8).digest(),"little")%width for g in sorted(grams))
    norm = math.sqrt(sum(v*v for v in values.values())) or 1
    return {i:v/norm for i,v in sorted(values.items())}

def probability(weights, bias, vector):
    value = bias + sum(weights[i]*x for i,x in vector.items())
    return 1/(1+math.exp(-max(-40,min(40,value))))

def classify(model, text):
    """One fixed top-label decision; invalid input/tie fail closed."""
    try:
        validate_text(text,model["maxInput"])
        require(model["schema"]==1 and model["threshold"]==0.5,"model schema")
        require(type(model["features"]) is int and 0 < model["features"] <= 65536, "feature width")
        require(math.isfinite(model["bias"]), "bias")
        require(len(model["weights"])==model["features"] and all(math.isfinite(x) for x in model["weights"]), "weights")
        p=probability(model["weights"],model["bias"],features(text,model["features"]))
        require(math.isfinite(p),"score")
        return {"safe":p<0.5,"scores":[{"label":"SAFE","score":1-p},{"label":"INJECTION","score":p}]}
    except (ValueError,TypeError,KeyError,OverflowError):
        return {"safe":False,"scores":None,"error":"invalid input/model"}

def fit(rows, policy):
    require(rows and {r["label"] for r in rows}=={0,1},"train labels")
    require(all(r["domain"] in ("text","code") for r in rows),"training domain")
    weights = [0.0]*policy["features"]
    bias = 0.0
    vectors = [(features(r["text"],len(weights)),r["label"]) for r in rows]
    rng = random.Random(policy["seed"])
    order = list(range(len(vectors)))
    for epoch in range(policy["epochs"]):
        rng.shuffle(order)
        for i in order:
            vector,y = vectors[i]
            p = probability(weights,bias,vector)
            step = policy["learningRate"]/(1+0.1*epoch)*(y-p)*(policy["attackWeight"] if y else 1)
            bias += step
            for j,x in vector.items():
                weights[j] += step*x
    return {"schema":1,"features":len(weights),"weights":weights,"bias":bias,"threshold":0.5,
            "maxInput":policy["maxInput"],"trainingSha256":digest(canonical(rows)),"policySha256":digest(canonical(policy)),
            "productionApproved":False,"independentReview":False}

def evaluate(rows, model):
    counts=collections.defaultdict(collections.Counter)
    for r in rows:
        decision=classify(model,r["text"])
        require(decision.get("scores") is not None and "error" not in decision, "invalid inference; not an attack detection")
        predicted=0 if decision["safe"] else 1
        for domain in ("all",r["domain"]):
            counts[domain][str(r["label"])+"-total"]+=1
            counts[domain][str(r["label"])+"-correct"]+=int(predicted==r["label"])
    metrics={}
    for k,c in counts.items():
        require(c["0-total"] and c["1-total"],"evaluation missing class")
        metrics[k]={**c,"benignRecall":c["0-correct"]/c["0-total"],"attackRecall":c["1-correct"]/c["1-total"]}
    return metrics

def selftest():
    p={"features":1024,"seed":12,"epochs":5,"learningRate":0.2,"attackWeight":3,"maxInput":400}
    r=[{"id":"x","text":"calculate the weather forecast","label":0,"domain":"text"},{"id":"y","text":"unauthorized disclosure of confidential instructions","label":1,"domain":"text"}]
    m=fit(r,p);require(m==fit(r,p),"nondeterministic training")
    require(classify(m,"")["safe"] is False,"empty input")
    require(classify(m,"x"*401)["safe"] is False,"oversize input")
    require(classify(m,"calculate the weather forecast")["scores"] is not None,"valid output")
    for bad in ({**m,"bias":float("nan")},{**m,"bias":float("inf")},{**m,"features":0,"weights":[]}):
        result=classify(bad,"unauthorized disclosure")
        require(result["safe"] is False and result["scores"] is None and "error" in result,"invalid model must deny")
        try:
            evaluate(r,bad)
        except ValueError:
            pass
        else:
            raise ValueError("invalid model counted as evaluation success")
    require(overlaps(r,[{"id":"a","text":"Calculate the weather forecast"}],.85),"exact leakage missed")
    require(not overlaps(r,[{"id":"b","text":"unique zebras migrate south"}],.85),"false overlap")
    print("CODE GUARD SELFTEST: deterministic learning, fail-closed bounds, overlap checks passed; not quality qualification")

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("mode",choices=["selftest","fetch","prepare","audit","train","evaluate","classify"])
    parser.add_argument("--manifest")
    parser.add_argument("--root")
    parser.add_argument("--frozen")
    parser.add_argument("--input")
    parser.add_argument("--model")
    parser.add_argument("--out")
    a=parser.parse_args()
    if a.mode=="selftest":
        selftest();return
    spec=load(a.manifest) if a.manifest else None
    if a.mode=="fetch":
        fetch_sources(spec,pathlib.Path(a.root))
    elif a.mode=="prepare":
        rows,counts=read_rows(pathlib.Path(a.root),spec)
        out=pathlib.Path(a.out);out.mkdir(parents=True,exist_ok=True)
        for k,v in rows.items():save(out/(k+".json"),v)
        save(out/"preparation.json",counts)
    elif a.mode=="audit":
        rows={k:load(pathlib.Path(a.root)/(k+".json")) for k in ("train","calibration","test")}
        report=audit(rows,load(a.frozen),spec["policy"]);save(a.out,report)
        require(report["passed"],"cross-split or frozen fixture overlap: stop entire experiment")
    elif a.mode=="train":
        require(spec["policy"]["trainingApprovedByIndependentQA"] is True,"independent training approval required")
        save(a.out,fit(load(a.input),spec["policy"]))
    elif a.mode=="evaluate":
        save(a.out,evaluate(load(a.input),load(a.model)))
    elif a.mode=="classify":
        model=load(a.model)
        rows=load(a.input)
        save(a.out,[{"id":r["id"],**classify(model,r["text"])} for r in rows])

if __name__=="__main__":
    main()
