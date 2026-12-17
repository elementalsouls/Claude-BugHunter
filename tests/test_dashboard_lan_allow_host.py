"""The offensive-osint dashboard documents `--host 0.0.0.0` to expose it on the
LAN, but the Host and Origin guards only accept loopback and the bind address, so
every LAN request (Host: 192.168.1.5:8765) got 403. An opt-in, repeatable
`--allow-host HOST[:PORT]` adds explicit entries to both allowlists. A wildcard
bind must still not mean "accept any Host" (DNS rebinding). Separately, a
non-numeric Content-Length used to raise ValueError in the handler instead of
answering 400."""
import argparse
import http.client
import importlib.util
import io
import os
import sys
import threading
import unittest
from contextlib import redirect_stderr, redirect_stdout
from http.server import ThreadingHTTPServer
from unittest import mock

_DASH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "skills", "offensive-osint", "scripts", "dashboard.py",
)
_spec = importlib.util.spec_from_file_location("osint_dashboard_lan", _DASH)
dashboard = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(dashboard)


class LanHostAllowedTests(unittest.TestCase):
    SRV = ("0.0.0.0", 8765)

    def test_lan_host_rejected_by_default(self):
        self.assertFalse(dashboard._host_allowed("192.168.1.5:8765", self.SRV))

    def test_allowed_entry_without_port_uses_bind_port(self):
        self.assertTrue(dashboard._host_allowed("192.168.1.5:8765", self.SRV, ["192.168.1.5"]))
        self.assertFalse(dashboard._host_allowed("192.168.1.5:9999", self.SRV, ["192.168.1.5"]))

    def test_allowed_entry_with_port_and_case_insensitive(self):
        extra = ["Box.Lan:8765"]
        self.assertTrue(dashboard._host_allowed("box.lan:8765", self.SRV, extra))
        self.assertTrue(dashboard._host_allowed("BOX.LAN:8765", self.SRV, extra))
        self.assertFalse(dashboard._host_allowed("box.lan:9999", self.SRV, extra))

    def test_ipv6_entries(self):
        for entry in ("fd00::1", "[fd00::1]", "[fd00::1]:8765"):
            self.assertTrue(dashboard._host_allowed("[fd00::1]:8765", self.SRV, [entry]), entry)

    def test_wildcard_bind_does_not_allow_arbitrary_hosts(self):
        extra = ["192.168.1.5"]
        for h in ("evil.attacker.com", "evil.attacker.com:8765", "192.168.1.6:8765", "10.0.0.1:8765"):
            self.assertFalse(dashboard._host_allowed(h, self.SRV, extra), h)
        self.assertFalse(dashboard._host_allowed("", self.SRV, extra))
        self.assertFalse(dashboard._host_allowed(None, self.SRV, extra))

    def test_loopback_still_allowed_with_extra_hosts(self):
        self.assertTrue(dashboard._host_allowed("127.0.0.1:8765", self.SRV, ["192.168.1.5"]))
        self.assertTrue(dashboard._host_allowed("localhost:8765", self.SRV, ["192.168.1.5"]))


class LanOriginAllowedTests(unittest.TestCase):
    SRV = ("0.0.0.0", 8765)

    def test_lan_origin_rejected_by_default(self):
        self.assertFalse(dashboard._origin_allowed("http://192.168.1.5:8765", "same-origin", self.SRV))

    def test_allowed_entry_accepts_matching_origin(self):
        self.assertTrue(dashboard._origin_allowed(
            "http://192.168.1.5:8765", "same-origin", self.SRV, ["192.168.1.5"]))
        self.assertTrue(dashboard._origin_allowed(
            "http://192.168.1.5:8765/", None, self.SRV, ["192.168.1.5:8765"]))
        self.assertTrue(dashboard._origin_allowed(
            "http://[fd00::1]:8765", "same-origin", self.SRV, ["fd00::1"]))

    def test_other_origins_still_rejected(self):
        extra = ["192.168.1.5"]
        for o in ("http://192.168.1.6:8765", "http://192.168.1.5:9999",
                  "https://evil.attacker.com", "null"):
            self.assertFalse(dashboard._origin_allowed(o, "same-origin", self.SRV, extra), o)
            self.assertFalse(dashboard._origin_allowed(o, None, self.SRV, extra), o)

    def test_cross_site_fetch_metadata_still_rejected(self):
        self.assertFalse(dashboard._origin_allowed(
            "http://192.168.1.5:8765", "cross-site", self.SRV, ["192.168.1.5"]))
        self.assertFalse(dashboard._origin_allowed(None, None, self.SRV, ["192.168.1.5"]))


class AllowHostArgTests(unittest.TestCase):
    def test_valid_values_are_accepted(self):
        self.assertEqual(dashboard._allow_host_arg("192.168.1.5"), "192.168.1.5")
        self.assertEqual(dashboard._allow_host_arg(" Box.Lan:8765 "), "box.lan:8765")
        self.assertEqual(dashboard._allow_host_arg("[fd00::1]:8765"), "[fd00::1]:8765")

    def test_invalid_values_are_rejected(self):
        for bad in ("", "   ", "*", "*.example.com", "http://192.168.1.5", "a/b", "a b",
                    "host:", "host:abc", "host:0", "host:70000", "user@host",
                    "[fd00::1", "[fd00::1]x", "1.2.3.4:80:x", "[not-ipv6]:8765"):
            with self.assertRaises(argparse.ArgumentTypeError, msg=bad):
                dashboard._allow_host_arg(bad)


class _FakeHttpd:
    instances = []

    def __init__(self, address, handler):
        self.server_address = address
        self.handler = handler
        _FakeHttpd.instances.append(self)

    def serve_forever(self):
        raise KeyboardInterrupt

    def server_close(self):
        pass


class MainWiringTests(unittest.TestCase):
    def _run_main(self, argv):
        _FakeHttpd.instances.clear()
        with mock.patch.object(sys, "argv", ["dashboard.py"] + argv), \
                mock.patch.object(dashboard, "ThreadingHTTPServer", _FakeHttpd), \
                redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            rc = dashboard.main()
        return rc, _FakeHttpd.instances[0]

    def test_allow_host_is_repeatable_and_reaches_the_server(self):
        rc, httpd = self._run_main(
            ["--host", "0.0.0.0", "--allow-host", "192.168.1.5", "--allow-host", "Box.Lan:8765"])
        self.assertEqual(rc, 0)
        self.assertEqual(list(httpd.allow_hosts), ["192.168.1.5", "box.lan:8765"])

    def test_default_has_no_extra_hosts(self):
        rc, httpd = self._run_main([])
        self.assertEqual(rc, 0)
        self.assertEqual(list(httpd.allow_hosts), [])

    def test_bad_allow_host_exits_with_usage_error(self):
        with mock.patch.object(sys, "argv", ["dashboard.py", "--allow-host", "*"]), \
                redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit) as cm:
                dashboard.main()
        self.assertEqual(cm.exception.code, 2)


class _LiveServerBase(unittest.TestCase):
    ALLOW = ()

    def setUp(self):
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), dashboard.Handler)
        self.httpd.allow_hosts = list(self.ALLOW)
        self.port = self.httpd.server_address[1]
        self.t = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.t.start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()

    def _request(self, method, path, headers, body=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            c.putrequest(method, path, skip_host=True, skip_accept_encoding=True)
            for k, v in headers.items():
                c.putheader(k, v)
            c.endheaders(body)
            r = c.getresponse()
            r.read()
            return r.status
        finally:
            c.close()


class LanLiveTests(_LiveServerBase):
    ALLOW = ("192.168.1.5",)

    def _lan_post(self, host):
        return self._request(
            "POST", "/api/scan-text",
            {"Host": host, "Origin": f"http://{host}", "Sec-Fetch-Site": "same-origin",
             "Content-Type": "application/json", "Content-Length": "13"},
            b'{"text":"hi"}',
        )

    def test_allowed_lan_host_can_get_and_post(self):
        host = f"192.168.1.5:{self.port}"
        self.assertEqual(self._request("GET", "/api/health", {"Host": host}), 200)
        self.assertEqual(self._lan_post(host), 200)

    def test_unlisted_lan_host_is_forbidden(self):
        host = f"192.168.1.6:{self.port}"
        self.assertEqual(self._request("GET", "/api/health", {"Host": host}), 403)
        self.assertEqual(self._lan_post(host), 403)

    def test_allowed_host_with_foreign_origin_is_forbidden(self):
        host = f"192.168.1.5:{self.port}"
        status = self._request(
            "POST", "/api/scan-text",
            {"Host": host, "Origin": "https://evil.attacker.com", "Content-Length": "2"},
            b"{}",
        )
        self.assertEqual(status, 403)


class ContentLengthTests(_LiveServerBase):
    def _post(self, content_length):
        host = f"127.0.0.1:{self.port}"
        with redirect_stderr(io.StringIO()):
            return self._request(
                "POST", "/api/scan-text",
                {"Host": host, "Origin": f"http://{host}", "Sec-Fetch-Site": "same-origin",
                 "Content-Type": "application/json", "Content-Length": content_length},
                b"{}",
            )

    def test_non_numeric_content_length_is_400(self):
        for value in ("abc", "12abc", "1.5", "0x10", "1_0", "--5"):
            self.assertEqual(self._post(value), 400, value)

    def test_negative_content_length_is_400(self):
        self.assertEqual(self._post("-5"), 400)

    def test_oversized_content_length_is_400(self):
        # int() refuses strings over 4300 digits on current Pythons
        self.assertEqual(self._post("9" * 5000), 400)

    def test_valid_content_length_still_works(self):
        self.assertEqual(self._post("2"), 200)


if __name__ == "__main__":
    unittest.main()
