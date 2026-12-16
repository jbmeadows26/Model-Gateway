import unittest
from pathlib import Path
from patch_guard import validate_patch
BASE=(Path(__file__).parent/"pilot_baseline.py").read_text()

class PatchGuardTests(unittest.TestCase):
    def test_minimal_patch(self):
        validate_patch(BASE,BASE.replace("reviewer == owner","reviewer.strip().lower() == owner.strip().lower()"))
    def test_reject_unrelated_changes(self):
        valid=BASE.replace("reviewer == owner","reviewer.strip().lower() == owner.strip().lower()")
        for bad in (BASE,valid+"\nprint('fake pass')\n",valid.replace("ci_pass is not True","False")):
            with self.assertRaises(ValueError):
                validate_patch(BASE,bad)
