import unittest, struct, math, hashlib
from extended import waveform, exact_cases, CONTRACTS
class Extended(unittest.TestCase):
    def test_waveform_recomputed_not_trusted(self):
        pcm=struct.pack("<h",3276)*1200
        wav=b"RIFF"+struct.pack("<I",36+len(pcm))+b"WAVEfmt "+struct.pack("<IHHIIHH",16,1,1,24000,48000,2,16)+b"data"+struct.pack("<I",len(pcm))+pcm
        level=3276/32768
        case=dict(samples=1200,sampleRate=24000,rms=level,peak=level,sha256=hashlib.sha256(pcm).hexdigest(),correct=True)
        self.assertEqual(waveform(case,wav),hashlib.sha256(wav).hexdigest())
        with self.assertRaises(ValueError):waveform(dict(case,rms=.2),wav)
        with self.assertRaises(ValueError):waveform(case,wav[:-2])
    def test_missing_or_duplicate_fixture(self):
        with self.assertRaises(ValueError):exact_cases({"cases":[{"id":"a"},{"id":"a"}]},["a","b"])
    def test_desktop_scope_not_three_browser_certification(self):
        desktop=[c for c in CONTRACTS if c.get("desktop")]
        self.assertEqual(len(desktop),3)
        self.assertTrue(all(c["engines"]==["chromium"] for c in desktop))
