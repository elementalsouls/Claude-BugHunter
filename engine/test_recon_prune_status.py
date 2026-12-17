"""prune_inert_params must not drop a live endpoint because it answered with an error.

It treated any status >= 400 as a "dead endpoint". So a parameter on an
auth-gated endpoint (401/403), on one that needs that parameter (400/422 without
it) or on one that is briefly rate limited (429) was pruned before the hunt ever
saw it, though those are among the most interesting surfaces to test.
"""
import unittest
from unittest import mock

import recon


def _item(path, param):
    return {"url": f"https://app.example.com{path}?{param}=FUZZ", "param": param,
            "method": "GET", "source": "gau"}


def _prune(responses, items):
    """responses: {(path, has_query): (status, body)}."""
    calls = []

    def fake_probe(url, timeout=12, allow=None):
        calls.append(url)
        path, _, query = url.partition("app.example.com")[2].partition("?")
        return responses[(path, bool(query))]

    with mock.patch.object(recon, "_probe", side_effect=fake_probe):
        kept = recon.prune_inert_params(items, log=lambda *a, **k: None)
    return [it["param"] for it in kept], calls


class PruneStatusTests(unittest.TestCase):
    def test_auth_gated_endpoint_is_kept_unjudged(self):
        for status in (401, 403):
            with self.subTest(status=status):
                kept, calls = _prune({("/api/me/orders", False): (status, "denied")},
                                     [_item("/api/me/orders", "order_id")])
                self.assertEqual(kept, ["order_id"])
                self.assertEqual(len(calls), 1, "a gated base needs no param probe")

    def test_rate_limited_or_unavailable_is_kept(self):
        for status in (405, 429, 503):
            with self.subTest(status=status):
                kept, _ = _prune({("/api/x", False): (status, "")}, [_item("/api/x", "q")])
                self.assertEqual(kept, ["q"])

    def test_required_param_400_is_compared_not_dropped(self):
        kept, _ = _prune({("/api/search", False): (400, '{"error":"missing q"}'),
                          ("/api/search", True): (200, '{"results":[]}')},
                         [_item("/api/search", "q")])
        self.assertEqual(kept, ["q"])

    def test_validation_422_with_a_different_message_is_kept(self):
        kept, _ = _prune({("/api/user", False): (422, '{"error":"id is required"}'),
                          ("/api/user", True): (422, '{"error":"id must be an integer"}')},
                         [_item("/api/user", "id")])
        self.assertEqual(kept, ["id"])

    def test_param_probe_error_status_on_live_base_is_kept(self):
        kept, _ = _prune({("/item", False): (200, "<html>list</html>"),
                          ("/item", True): (400, "bad id")},
                         [_item("/item", "id")])
        self.assertEqual(kept, ["id"], "a param that changes 200 into 400 is processed")

    def test_param_probe_gated_is_kept(self):
        kept, _ = _prune({("/doc", False): (200, "<html>index</html>"),
                          ("/doc", True): (403, "forbidden")},
                         [_item("/doc", "file")])
        self.assertEqual(kept, ["file"])

    def test_dead_endpoint_is_still_dropped(self):
        for status in (404, 410):
            with self.subTest(status=status):
                kept, _ = _prune({("/gone", False): (status, "not found")}, [_item("/gone", "x")])
                self.assertEqual(kept, [])

    def test_param_probe_404_is_still_dropped(self):
        kept, _ = _prune({("/p", False): (200, "ok"), ("/p", True): (404, "nope")}, [_item("/p", "x")])
        self.assertEqual(kept, [])

    def test_inert_param_is_still_dropped(self):
        body = "<html>same page</html>"
        kept, _ = _prune({("/page", False): (200, body), ("/page", True): (200, body)},
                         [_item("/page", "utm")])
        self.assertEqual(kept, [])

    def test_identical_error_on_both_probes_is_inert(self):
        kept, _ = _prune({("/e", False): (400, "Bad Request"), ("/e", True): (400, "Bad Request")},
                         [_item("/e", "x")])
        self.assertEqual(kept, [], "a param with no effect on a 400 page is still inert")

    def test_failed_probe_is_still_kept(self):
        kept, _ = _prune({("/f", False): (0, "")}, [_item("/f", "x")])
        self.assertEqual(kept, ["x"])


if __name__ == "__main__":
    unittest.main()
