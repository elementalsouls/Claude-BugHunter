"""osint.probe must report a host that answered as live, however its redirects end.

A redirect loop (a host that sets a cookie and redirects to itself, which a
cookie-less curl never satisfies) or a chain longer than MAX_REDIRECTS used to
exhaust the hop loop on https and then on http, so probe() returned None and the
host was dropped from the run as "dead/no-DNS".
"""
import unittest
from unittest import mock

import osint
from scope import Scope


def _reply(status, location=None):
    head = f"HTTP/1.1 {status} x\r\n"
    if location:
        head += f"Location: {location}\r\n"
    return head + "Server: nginx\r\n\r\n"


class ProbeRedirectBudget(unittest.TestCase):
    def setUp(self):
        self.allow = Scope(["app.example.com"]).in_scope_host
        self.calls = []

    def _probe(self, responder):
        def fake_run(cmd, timeout=0):
            self.calls.append(cmd[-1])
            return responder(cmd[-1])
        with mock.patch.object(osint, "_run", side_effect=fake_run):
            return osint.probe("app.example.com", allow=self.allow)

    def test_self_redirect_loop_is_live(self):
        got = self._probe(lambda url: _reply(302, "/"))
        self.assertIsNotNone(got, "a host that answered must not be reported dead")
        self.assertEqual(got["status"], 302)
        self.assertEqual(got["url"], "https://app.example.com/")
        self.assertEqual(got["server"], "nginx")
        self.assertEqual(len(self.calls), 1, "a loop must not be re-requested")

    def test_two_hop_loop_is_live_and_stops_at_the_repeat(self):
        def responder(url):
            return _reply(302, "/login" if url.endswith(".com/") else "/")
        got = self._probe(responder)
        self.assertIsNotNone(got)
        self.assertEqual(got["url"], "https://app.example.com/login")
        self.assertEqual(self.calls, ["https://app.example.com/", "https://app.example.com/login"])

    def test_chain_longer_than_budget_reports_last_hop(self):
        got = self._probe(lambda url: _reply(301, url + "x/"))
        self.assertIsNotNone(got)
        self.assertEqual(got["status"], 301)
        self.assertEqual(len(self.calls), osint.MAX_REDIRECTS + 1,
                         "the hop budget still bounds the number of requests")
        self.assertTrue(all(c.startswith("https://") for c in self.calls),
                        "a live https host must not fall back to http")

    def test_chain_within_budget_is_still_followed(self):
        def responder(url):
            depth = url.count("x/")
            return _reply(200) if depth == osint.MAX_REDIRECTS else _reply(301, url + "x/")
        got = self._probe(responder)
        self.assertEqual(got["status"], 200)
        self.assertEqual(len(self.calls), osint.MAX_REDIRECTS + 1)

    def test_offscope_redirect_still_not_followed(self):
        got = self._probe(lambda url: _reply(302, "https://evil.test/"))
        self.assertEqual(got["status"], 302)
        self.assertFalse(any("evil.test" in c for c in self.calls))

    def test_dead_host_is_still_none(self):
        self.assertIsNone(self._probe(lambda url: ""))
        self.assertEqual(self.calls, ["https://app.example.com/", "http://app.example.com/"])

    def test_probe_hosts_keeps_looping_host(self):
        scope = Scope(["app.example.com"])
        with mock.patch.object(osint, "_pd_httpx", return_value=None), \
             mock.patch.object(osint, "_run", side_effect=lambda cmd, timeout=0: _reply(302, "/")):
            targets, _tool = osint.probe_hosts(["app.example.com"], log=lambda *a: None, scope=scope)
        self.assertEqual([t["host"] for t in targets], ["app.example.com"])


if __name__ == "__main__":
    unittest.main()
