#!/usr/bin/env python3
"""Offline intake of synthetic engineering CI outputs; never execute model code."""
import argparse
import hashlib
import json
import math
import re
import sys
import unittest
from pathlib import Path

FIXTURES = {'F01', 'F02', 'F03'}
FIELDS = {'fixture', 'model', 'revision', 'answer', 'generated_tokens', 'seconds', 'status'}
STAMP = r'(?:\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z )?'
LINE = re.compile('^' + STAMP + r'CANDIDATE (\{.*\})$')


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('duplicate JSON key')
        result[key] = value
    return result


def intake(log, model, revision):
    if not isinstance(model, str) or not model or not re.fullmatch(r'[a-f0-9]{40}', revision):
        raise ValueError('invalid expected identity')
    if len(log.encode()) > 8_000_000:
        raise ValueError('log too large')
    rows = {}
    for line in log.splitlines():
        match = LINE.fullmatch(line)
        if not match:
            continue
        row = json.loads(match[1], object_pairs_hook=unique_object)
        if set(row) != FIELDS or row['model'] != model or row['revision'] != revision:
            raise ValueError('schema or identity mismatch')
        fixture = row['fixture']
        if not isinstance(fixture, str) or fixture not in FIXTURES or fixture in rows:
            raise ValueError('unknown or duplicate fixture')
        answer, tokens, seconds = row['answer'], row['generated_tokens'], row['seconds']
        if (not isinstance(answer, str) or not answer.strip() or len(answer.encode()) > 32768
                or type(tokens) is not int or not 1 <= tokens <= 256
                or type(seconds) not in (float, int) or not math.isfinite(seconds) or seconds < 0
                or row['status'] != 'ungraded'):
            raise ValueError('invalid candidate evidence')
        rows[fixture] = {'fixture': fixture, 'sha256': hashlib.sha256(answer.encode()).hexdigest(),
                         'generated_tokens': tokens, 'seconds': seconds,
                         'token_cap_reached': tokens == 256, 'status': 'manual-review-required'}
    if set(rows) != FIXTURES:
        raise ValueError('incomplete evidence')
    return {'model': model, 'revision': revision, 'evidence_complete': True,
            'qualified': False, 'fixtures': [rows[k] for k in sorted(rows)]}


class Tests(unittest.TestCase):
    model = 'synthetic/model'
    revision = 'a' * 40

    def row(self, fixture, **changes):
        return dict(fixture=fixture, model=self.model, revision=self.revision,
                    answer='synthetic answer', generated_tokens=12, seconds=0.5,
                    status='ungraded', **{}) | changes

    def log(self, *rows):
        return '\n'.join('2026-12-07T14:00:00.123Z CANDIDATE ' + json.dumps(r) for r in rows)

    def check(self, log):
        return intake(log, self.model, self.revision)

    def good(self):
        return [self.row(k) for k in sorted(FIXTURES)]

    def test_complete(self):
        r = self.check(self.log(*self.good()))
        self.assertTrue(r['evidence_complete']); self.assertFalse(r['qualified'])
        self.assertEqual(len(r['fixtures']), 3)

    def test_missing(self):
        with self.assertRaises(ValueError): self.check(self.log(*self.good()[:2]))

    def test_duplicate(self):
        with self.assertRaises(ValueError): self.check(self.log(*self.good(), self.row('F01')))

    def test_identity(self):
        for change in ({'model':'other'}, {'revision':'b'*40}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.check(self.log(self.row('F01', **change), *self.good()[1:]))

    def test_invalid(self):
        for change in ({'generated_tokens':True}, {'generated_tokens':0}, {'generated_tokens':257},
                       {'seconds':float('nan')}, {'seconds':-1}, {'answer':' '},
                       {'status':'passed'}, {'unexpected':1}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.check(self.log(self.row('F01', **change), *self.good()[1:]))

    def test_cap(self):
        r = self.check(self.log(self.row('F01', generated_tokens=256), *self.good()[1:]))
        self.assertTrue(r['fixtures'][0]['token_cap_reached']); self.assertFalse(r['qualified'])

    def test_duplicate_json_key(self):
        log = self.log(*self.good()).replace('"fixture": "F01"', '"fixture": "F01", "fixture": "F01"')
        with self.assertRaises(ValueError): self.check(log)

    def test_ignores_script_echo(self):
        r = self.check('print("CANDIDATE " + json.dumps(row))\n' + self.log(*self.good()))
        self.assertTrue(r['evidence_complete'])


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--self-test', action='store_true')
    p.add_argument('--log', type=Path)
    p.add_argument('--model'); p.add_argument('--revision')
    a = p.parse_args()
    if a.self_test:
        sys.exit(not unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests)).wasSuccessful())
    if not all((a.log, a.model, a.revision)):
        p.error('provide --log, --model and --revision, or --self-test')
    if a.log.stat().st_size > 8_000_000:
        p.error('log too large')
    print(json.dumps(intake(a.log.read_text(encoding='utf-8-sig'), a.model, a.revision), indent=2))
