"""EG79 regression of the reviewed Phi correction; no arbitrary source loading."""
import unittest

# Exact F02 correction from job 146732218892 (whitespace normalized only).
def retry(status, attempts, limit):
    if not isinstance(attempts, int) or attempts < 0:
        raise ValueError("Attempts must be a non-negative integer")
    if not isinstance(limit, int) or limit < 0:
        raise ValueError("Limit must be a non-negative integer")
    if not isinstance(status, int):
        raise ValueError("Status must be an integer")
    if isinstance(attempts, bool) or isinstance(limit, bool):
        raise ValueError("Attempts and limit must be non-boolean integers")
    valid_statuses = {408, 429, 500, 502, 503, 504}
    return status in valid_statuses and attempts < limit


def handoff(*, smoke, coding, debugging, review, independent_review, isolated_qa, cost_verified):
    """Policy predicate only: caller must independently authenticate evidence."""
    return all(v is True for v in (smoke, coding, debugging, review, independent_review, isolated_qa, cost_verified))


class Tests(unittest.TestCase):
    def test_http_range(self):
        for status in range(100, 600):
            with self.subTest(status=status):
                self.assertIs(retry(status, 0, 1), status in {408, 429, 500, 502, 503, 504})

    def test_exhaustion(self):
        for status in (408, 429, 500, 502, 503, 504):
            for attempts, limit in ((0, 0), (1, 1), (2, 1)):
                with self.subTest(status=status, attempts=attempts, limit=limit):
                    self.assertIs(retry(status, attempts, limit), False)

    def test_invalid_counters(self):
        for value in (True, False, -1, 1.0, "1", None):
            for args in ((503, value, 1), (503, 0, value)):
                with self.subTest(args=args), self.assertRaises(ValueError):
                    retry(*args)

    def test_valid_boundaries(self):
        self.assertIs(retry(503, 1, 2), True)
        self.assertIs(retry(503, 2, 2), False)

    def test_gate(self):
        flags = dict(smoke=True, coding=True, debugging=True, review=True,
                     independent_review=True, isolated_qa=True, cost_verified=True)
        self.assertIs(handoff(**flags), True)
        for key in flags:
            for value in (False, None, 1, "true"):
                with self.subTest(key=key, value=value):
                    self.assertIs(handoff(**(flags | {key: value})), False)
        self.assertIs(handoff(**(flags | {'coding': False, 'review': False})), False)

if __name__ == '__main__':
    unittest.main(verbosity=2)
