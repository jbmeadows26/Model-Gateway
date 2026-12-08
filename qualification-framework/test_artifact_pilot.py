"""Synthetic evidence contract tests only; no model inference."""
import copy, hashlib, io, json, unittest, zipfile
import artifact_pilot as p

def fixture():
    row = dict(scope="isolated-bge-private-retrieval", sha=p.HEAD, engine="chromium",
               model=p.MODEL, revision=p.REVISION, passed=True, fixtureGatePassed=True,
               outbound=[], installation="Download verified. Ready for local execution.",
               physicalDevice=False, productionApproved=False, redistributionApproved=False,
               qualityCertified=False, cases=[])
    for cid, expected in p.CASES.items():
        scores = [0.1, 0.2, 0.3]
        scores[expected] = 0.9
        row["cases"].append(dict(id=cid, scores=scores, expected=expected,
            ranked=sorted(range(3), key=lambda i:-scores[i]), correct=True, dimensions=384))
    return row

def archive(row, filename="chromium.json"):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr(filename, json.dumps(row))
    blob = buf.getvalue()
    meta = dict(id=1, name="bge-private-retrieval-chromium", expired=False,
        workflow_run=dict(id=p.RUN, head_sha=p.HEAD, repository_id=1476433555,
                          head_repository_id=1476433555),
        size_in_bytes=len(blob), digest="sha256:"+hashlib.sha256(blob).hexdigest())
    return meta, blob

class Contract(unittest.TestCase):
    def test_valid_contract(self):
        self.assertEqual(p.validate_artifact(*archive(fixture()), "chromium")["fixtures"], 3)
    def test_identity_and_gate_mismatch(self):
        for patch in ({"sha":"x"}, {"engine":"webkit"}, {"model":"other"}, {"revision":"x"},
                      {"passed":False}, {"fixtureGatePassed":False}, {"outbound":["bad"]},
                      {"redistributionApproved":True}, {"failure":"error"}, {"cases":[]}):
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                p.validate_artifact(*archive(fixture() | patch), "chromium")
    def test_fixture_failures(self):
        for key, value in (("correct",False), ("scores",[0.1,0.9,0.3]), ("ranked",[1,0,2]),
                           ("dimensions",1), ("expected",1)):
            row = fixture()
            row["cases"][0][key] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                p.validate_artifact(*archive(row), "chromium")
        row = fixture()
        row["cases"][1] = copy.deepcopy(row["cases"][0])
        with self.assertRaises(ValueError):
            p.validate_artifact(*archive(row), "chromium")
    def test_digest_corruption_and_path(self):
        meta, blob = archive(fixture())
        with self.assertRaises(ValueError):
            p.validate_artifact(meta, blob[:-1]+b"x", "chromium")
        with self.assertRaises(ValueError):
            p.validate_artifact(*archive(fixture(), "../chromium.json"), "chromium")
        with self.assertRaises(ValueError):
            p.validate_artifact(meta | {"expired": True}, blob, "chromium")
    def test_incomplete_duplicate_and_invalid_json(self):
        with self.assertRaises(ValueError):
            p.complete({"total_count":2, "jobs":[]}, "jobs")
        with self.assertRaises(ValueError):
            p.select([{"name":"a"},{"name":"a"}], "a")
        with self.assertRaises(ValueError):
            p.unique_json(b'{"passed":false,"passed":true}')
        with self.assertRaises(ValueError):
            p.unique_json(b'{"x":NaN}')
    def test_native_step_required(self):
        run = dict(id=p.RUN, head_sha=p.HEAD, run_attempt=1, event="pull_request",
                   path=".github/workflows/bge-private-retrieval.yml",
                   repository={"full_name":p.REPO}, head_repository={"full_name":p.REPO},
                   status="completed", conclusion="success")
        jobs = [dict(name=f"candidate ({e})", status="completed", conclusion="success",
                     run_id=p.RUN, head_sha=p.HEAD, run_attempt=1,
                     steps=[dict(name=p.STEP,status="completed",conclusion="success")]) for e in p.ENGINES]
        p.validate_run(run,jobs)
        with self.assertRaises(ValueError):
            p.validate_run(run,jobs[:-1])
        jobs[0]["steps"][0]["conclusion"] = "skipped"
        with self.assertRaises(ValueError):
            p.validate_run(run,jobs)
if __name__ == "__main__":
    unittest.main()
