"""default_fetch's stdlib fallback must keep the body of a 4xx/5xx response.

`requests` is an optional extra, so the urllib path is the default install. urllib
raises HTTPError for every non-2xx status; the body (a DB error page on a 500, a
reflected payload on a 404) is on that error object and has to reach the oracle.
"""
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest import mock

import verifier

_SQL_PAGE = b"<h1>Error</h1>You have an error in your SQL syntax near ''' at line 1"
_XSS_PAGE = b"<p>No page named <script>alert(1)</script> was found</p>"


class _Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith("/item"):
            status, body = 500, _SQL_PAGE
        elif self.path.startswith("/go"):  # also matches /golower
            status, body = 302, b"moved"
        else:
            status, body = 404, _XSS_PAGE
        self.send_response(status)
        if status == 302:
            # An HTTP/2 proxy lowercases every header name (RFC 9110: case-insensitive).
            name = "location" if self.path.startswith("/golower") else "Location"
            self.send_header(name, "https://evil.example/")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class _Scope:
    def reject_reason(self, url):
        return None


class StdlibFetchKeepsErrorBody(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = HTTPServer(("127.0.0.1", 0), _Handler)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.srv.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()

    def _run(self, vuln_class, request):
        f = {"vuln_class": vuln_class, "url": self.base + "/", "request": request}
        # Simulate the default install: `requests` is not importable.
        with mock.patch.dict(sys.modules, {"requests": None}):
            verifier.capture_exchange(f, verifier.default_fetch, _Scope())
        verifier.corroborate(f)
        return f

    def test_sqli_error_page_on_500_is_judged(self):
        f = self._run("sqli", "GET /item?id=1'")
        self.assertEqual(f["exchange"]["status"], 500)
        self.assertIn("SQL syntax", f["exchange"]["body_excerpt"])
        self.assertEqual(f["corroboration"], "confirmed", f["corroboration_signal"])

    def test_reflection_on_404_is_judged(self):
        f = self._run("xss", "GET /missing?p=<script>alert(1)</script>")
        self.assertEqual(f["exchange"]["status"], 404)
        self.assertEqual(f["corroboration"], "confirmed", f["corroboration_signal"])

    def test_redirect_location_still_read(self):
        f = self._run("open-redirect", "GET /go?next=https://evil.example/")
        self.assertEqual(f["exchange"]["status"], 302)
        self.assertEqual(f["corroboration"], "confirmed", f["corroboration_signal"])

    def test_lowercase_location_header_is_read(self):
        f = self._run("open-redirect", "GET /golower?next=https://evil.example/")
        self.assertEqual(f["exchange"]["status"], 302)
        self.assertEqual(f["exchange"]["location"], "https://evil.example/")
        self.assertEqual(f["corroboration"], "confirmed", f["corroboration_signal"])


if __name__ == "__main__":
    unittest.main()
