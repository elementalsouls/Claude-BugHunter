"""auth_enforcement_sweep must not call a sweep "verified" when nothing answered 401/403.

The sweep flags a declared-secured operation as broken when an unauthenticated
probe reaches the handler (200/201/202/204/422). Every other outcome fell into
the same success line, "N/N declared-secured op(s) correctly enforce auth
(401/403) — verified", including a 404 (wrong path), a 5xx, a redirect and no
response at all. A sweep that reached no handler, or probed nothing, read as a
passed access-control check.
"""
import unittest
import urllib.error
from unittest import mock

import recon

BASE = "https://api.shop.test"
SPEC = {"security": [{"key": []}],
        "paths": {"/a": {"get": {}}, "/b": {"get": {}}, "/c": {"get": {}}}}


def _sweep(codes, spec=SPEC):
    """Run the sweep with each probe answering the next status in `codes`."""
    answers = iter(codes)
    logs = []

    class Opener:
        def open(self, req, timeout=10):
            code = next(answers)
            if code == 0:
                raise OSError("connection refused")
            if code in (200, 201, 202, 204):
                return mock.Mock(status=code)
            raise urllib.error.HTTPError(req.full_url, code, "x", {}, None)

    with mock.patch.object(recon, "_OPENER", Opener()), mock.patch("time.sleep"):
        broken = recon.auth_enforcement_sweep(spec, BASE, log=logs.append)
    return broken, "\n".join(logs)


class AuthSweepUnverified(unittest.TestCase):
    def test_all_401_403_is_verified(self):
        broken, log = _sweep([401, 403, 401])
        self.assertEqual(broken, [])
        self.assertIn("3/3 declared-secured op(s) correctly enforce auth (401/403) — verified", log)
        self.assertNotIn("NOT verified", log)

    def test_404s_are_not_verified(self):
        broken, log = _sweep([404, 404, 401])
        self.assertEqual(broken, [])
        self.assertNotIn("— verified", log)
        self.assertIn("1/3 declared-secured op(s) answered 401/403; 2 NOT verified (404 x2)", log)

    def test_no_response_and_5xx_are_not_verified(self):
        broken, log = _sweep([0, 503, 302])
        self.assertEqual(broken, [])
        self.assertNotIn("— verified", log)
        self.assertIn("0/3", log)
        self.assertIn("3 NOT verified (no response x1, 302 x1, 503 x1)", log)

    def test_broken_still_reported_with_unverified(self):
        broken, log = _sweep([200, 404, 401])
        self.assertEqual([b["url"] for b in broken], [BASE + "/a"])
        self.assertIn("1/3 declared-secured op(s) NOT auth-enforced", log)
        self.assertIn("1 NOT verified (404 x1)", log)

    def test_nothing_probed_is_not_verified(self):
        broken, log = _sweep([], spec={"paths": {"/open": {"get": {}}}})
        self.assertEqual(broken, [])
        self.assertNotIn("— verified", log)
        self.assertIn("no declared-secured op(s) probed", log)


if __name__ == "__main__":
    unittest.main()
