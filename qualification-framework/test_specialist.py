import unittest
from specialist import check_case, check_record, wer, REFERENCE
from artifact_portfolio import CONTRACTS

class Specialist(unittest.TestCase):
    def contract(self,kind):
        return next(c for c in CONTRACTS if c.get("kind")==kind)
    def test_classification_recomputes_probabilities(self):
        c=self.contract("classification")
        labels=list(c["cases"].values())
        row={"correct":True,"expected":labels[0],"observed":labels[0],
             "raw":[{"label":v,"score":1 if i==0 else 0} for i,v in enumerate(labels)]}
        check_case(row,labels[0],c)
        row["raw"][0]["score"]=0
        with self.assertRaises(ValueError):check_case(row,labels[0],c)
    def test_speech_recomputes_wer(self):
        c=self.contract("speech")
        row={"correct":True,"transcript":REFERENCE,"reference":REFERENCE,"wordErrorRate":0,"samples":8000}
        check_case(row,"speech",c)
        self.assertEqual(wer("one two three","one three"),1/3)
        row["transcript"]="unrelated"
        with self.assertRaises(ValueError):check_case(row,"speech",c)
        with self.assertRaises(ValueError):check_record({},c)
    def test_ner_not_trusting_correct_flag(self):
        c=self.contract("ner")
        row={"correct":True,"expected":[],"observed":[],"raw":[]}
        check_case(row,[],c)
        row["raw"]=[{"word":"Alice","entity":"B-PER","score":0.9}]
        with self.assertRaises(ValueError):check_case(row,[],c)
    def test_image_negative_gate(self):
        c=self.contract("vision")
        check_record({"invalidImageRejected":True},c)
        with self.assertRaises(ValueError):check_record({},c)
        with self.assertRaises(ValueError):check_case({"correct":True,"answer":"red","expected":"red","width":999,"height":512},"red",c)
