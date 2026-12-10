"""Canonical identity and coverage, not an authority for model promotion."""
from collections import Counter
import re
from artifact_pilot import HEAD, REPO, require, select

# Explicit checkpoint identity, not provider name or capability count. Only
# reviewed mappings may be added; quantizations and modalities of the same
# checkpoint must map to the same canonical ID.
IDENTITIES = {
    "bge-private-retrieval": ("baai/bge-small-en-v1.5","retrieval"),
    "e5-private-retrieval": ("intfloat/e5-small-v2","retrieval"),
    "minilm-private-retrieval": ("sentence-transformers/all-minilm-l6-v2","retrieval"),
    "nomic-private-retrieval": ("nomic-ai/nomic-embed-text-v1.5","retrieval"),
    "msmarco-private-reranking": ("cross-encoder/ms-marco-minilm-l6-v2","reranking"),
    "bert-private-ner": ("bert-base-ner","named-entity-recognition"),
    "xlmr-private-language-detection": ("xlm-roberta-base-language-detection","language-detection"),
    "deberta-private-nli": ("cross-encoder/nli-deberta-v3-xsmall","natural-language-inference"),
    "injection-guard-private-classification": ("horizon-labs/prompt-injection-guard-small","prompt-injection-detection"),
    "docornot-private-classification": ("mozilla/docornot","document-classification"),
    "smolvlm-private-vision": ("huggingfacetb/smolvlm-256m-instruct","image-understanding"),
    "florence-private-ocr": ("florence-2-base-ft","ocr-and-three-field-arithmetic"),
    "whisper-private-transcription": ("openai/whisper-tiny.en","speech-transcription"),
    "moonshine-private-transcription": ("moonshine-tiny","speech-transcription"),
    "moonshine-base-private-transcription": ("moonshine-base","speech-transcription"),
    "qwen3-private-coding": ("qwen/qwen3-0.6b","coding"),
    "kokoro-private-synthesis": ("kokoro-82m-v1.0","acoustic-synthesis"),
    "kokoro-private-tts": ("kokoro-82m-v1.0","english-text-to-speech"),
    "gemma4-e2b-litert": ("gemma-4-e2b-it","text-and-code-review"),
    "gemma4-vision-litert": ("gemma-4-e2b-it","image-understanding"),
    "gemma4-audio-litert": ("gemma-4-e2b-it","synthetic-speech-transcription"),
    "qwen25-private-general": ("qwen/qwen2.5-0.5b-instruct","general-conformance"),
    "qwen35-08b-litert": ("qwen/qwen3.5-0.8b","general-conformance"),
    "flan-t5-small-general": ("google/flan-t5-small","general-conformance"),
    "multimodal-document-review": (None,"independent-document-review"),
}
# Historical failures kept separate from the green isolation-only run.
REJECTIONS = {
    "qwen25-private-general": (48020494233,47776552552,"Blocked general candidate isolation (not model acceptance)"),
    "qwen35-08b-litert": (48020493873,47841059792,"Blocked candidate isolation (not model acceptance)"),
    "flan-t5-small-general": (48020493671,47883780202,"Rejected candidate isolation (not model acceptance)"),
    "multimodal-document-review": (48020493772,47769082389,"Blocked document reviewer isolation (not model acceptance)"),
}

def verify_isolation(key, run, jobs):
    run_id, failure_id, isolation_name=REJECTIONS[key]
    require(run.get("id")==run_id and run.get("head_sha")==HEAD and run.get("run_attempt")==1
            and run.get("event")=="pull_request" and run.get("path")==".github/workflows/"+key+".yml"
            and run.get("repository",{}).get("full_name")==REPO
            and run.get("head_repository",{}).get("full_name")==REPO
            and run.get("status")=="completed" and run.get("conclusion")=="success",
            "isolation run identity mismatch")
    isolation=select(jobs,isolation_name)
    candidate=select(jobs,"candidate")
    require(isolation.get("status")=="completed" and isolation.get("conclusion")=="success"
            and candidate.get("status")=="completed" and candidate.get("conclusion")=="skipped"
            and all(j.get("run_id")==run_id and j.get("head_sha")==HEAD and j.get("run_attempt")==1
                    for j in (isolation,candidate))
            and len(jobs)==2, "isolation evidence incomplete or contradictory")
    return {"candidate":key,"state":"rejected-isolation-only","source_run":run_id,
            "source_attempt":1,"historical_failure_run":failure_id,"actual_native_execution":False}

def verified_source(key, source, contracts, engines):
    """Validate canonical handoff against actual adapter receipts, not coverage labels.
    Receipts remain historical evidence, never qualification or release approval.
    """
    contract=contracts.get(key)
    if contract is None or source is None:
        return False
    if (source.get("source_run")!=contract["run"]
            or source.get("source_attempt")!=contract.get("attempt",1)
            or source.get("model")!=contract["model"]
            or source.get("revision")!=contract["revision"]
            or source.get("qualification")!="not-determined"):
        return False
    results=source.get("results")
    expected=set(contract.get("engines",engines))
    if not isinstance(results,list) or len(results)!=len(expected):
        return False
    if not all(isinstance(r,dict) and r.get("candidate")==key
               and r.get("state")=="artifact-fixtures-verified"
               and type(r.get("artifact_id")) is int and r["artifact_id"]>0
               and isinstance(r.get("archive_sha256"),str)
               and re.fullmatch(r"[a-f0-9]{64}",r["archive_sha256"])
               and type(r.get("fixtures")) is int and r["fixtures"]>0
               for r in results):
        return False
    if {r.get("engine") for r in results}!=expected or len({r["artifact_id"] for r in results})!=len(results):
        return False
    # Matching claims alone are not provenance. The archived Gemma adapters
    # attest exact runtime/weight identities; legacy adapters attest neither.
    # Do not accept a consumer-supplied digest or version even if every engine
    # repeats it, nor allow known Gemma provenance to disappear.
    if contract.get("kind","").startswith("gemma-"):
        from extended import GDIG
        if not all(r.get("runtime_version")=="0.20.1" and r.get("weight_sha256")==GDIG
                   and type(r.get("storage_bytes")) is int and r["storage_bytes"]==2340870772
                   for r in results):
            return False
    elif any(r.get(field) is not None for r in results for field in ("runtime_version","weight_sha256","storage_bytes")):
        return False
    return True

def inventory(registry, coverage, reports, isolation):
    from artifact_portfolio import CONTRACTS, ENGINES
    contracts={c["candidate"]:c for c in CONTRACTS}
    keys=set(registry["candidates"])
    require(keys==set(IDENTITIES),"unmapped or removed registry candidate")
    rows=[]
    for key in sorted(keys):
        model,capability=IDENTITIES[key]
        cov=select([dict(x,name=x["candidate"]) for x in coverage],key)
        matches=[x for x in reports if x.get("candidate")==key]
        rejects=[x for x in isolation if x.get("candidate")==key]
        if key in REJECTIONS:
            expected_run,expected_failure,_=REJECTIONS[key]
            rejected=rejects[0] if len(rejects)==1 else None
            valid=(rejected is not None and rejected.get("state")=="rejected-isolation-only"
                   and rejected.get("source_run")==expected_run
                   and rejected.get("source_attempt")==1
                   and rejected.get("historical_failure_run")==expected_failure
                   and rejected.get("actual_native_execution") is False)
            state="rejected-isolation-only" if valid else "isolation-unverified"
            source=rejected if valid else None
        else:
            state=cov["state"]
            source=matches[0] if len(matches)==1 else None
            if state=="artifact-fixtures-verified" and not verified_source(key,source,contracts,ENGINES):
                state="blocked"
                source=None
        rows.append({"candidate":key,"canonical_checkpoint":model,"capability":capability,
                     "evidence_state":state,"source_head":HEAD,
                     "source_run":source.get("source_run") if source else None,
                     "source_attempt":source.get("source_attempt") if source else None,
                     "historical_failure_run":source.get("historical_failure_run") if source else None,
                     "artifact_identity":source.get("model") if source else None,
                     "artifact_revision":source.get("revision") if source else None,
                     "runtime_version":next((x.get("runtime_version") for x in (source or {}).get("results",[]) if x.get("state")=="artifact-fixtures-verified" and x.get("runtime_version")),None),
                     "weight_sha256":next((x.get("weight_sha256") for x in (source or {}).get("results",[]) if x.get("state")=="artifact-fixtures-verified" and x.get("weight_sha256")),None),
                     "license_provenance":"not-complete",
                     "physical_device_acceptance":"not-established",
                     "qualification":"not-determined","production_approved":False})
    # A capability-level success is not a model qualification; never count
    # an isolation-only job, absent artifact, or multi-model workflow.
    covered={r["canonical_checkpoint"] for r in rows if r["canonical_checkpoint"] is not None
             and r["evidence_state"]=="artifact-fixtures-verified"}
    return {"schema":"gateway.canonical-qualification-inventory.v1",
            "source_head":HEAD,"historical":True,"registered_capabilities":len(rows),
            "distinct_checkpoint_candidates":len({r["canonical_checkpoint"] for r in rows if r["canonical_checkpoint"]}),
            "distinct_checkpoints_with_verified_artifact_fixtures":len(covered),
            "evidence_state_counts":dict(Counter(r["evidence_state"] for r in rows)),
            "new_qualified_models":0,"qualification_count_authoritative":False,
            "production_approved":False,"rows":rows}
