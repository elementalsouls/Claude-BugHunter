"""A path-traversal request is replayed with its `..` segments intact."""
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest import mock

import verifier

BASE = "http://target.test/static/app.js"


class _Handler(BaseHTTPRequestHandler):
    """Serves a passwd line only to a request whose path still climbs out of /static/."""
    seen = []

    def do_GET(self):
        self.seen.append(self.path)
        leak = self.path.startswith("/static/../")
        body = b"root:x:0:0:root:/root:/bin/sh" if leak else b"not found"
        self.send_response(200 if leak else 404)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class _Scope:
    def reject_reason(self, url):
        return None


class ParseKeepsDotSegments(unittest.TestCase):
    def url(self, request):
        return verifier.parse_get(request, BASE)[0]

    def test_request_line(self):
        self.assertEqual(self.url("GET /static/../../etc/passwd?x=1 HTTP/1.1"),
                         "http://target.test/static/../../etc/passwd?x=1")

    def test_curl_path_as_is(self):
        self.assertEqual(self.url("curl --path-as-is http://target.test/static/../../etc/passwd"),
                         "http://target.test/static/../../etc/passwd")

    def test_curl_without_the_flag_collapses_like_curl_does(self):
        self.assertEqual(self.url("curl 'http://target.test/static/../../etc/passwd?x=1'"),
                         "http://target.test/etc/passwd?x=1")

    def test_other_targets_resolve_as_before(self):
        self.assertEqual(self.url("GET /go?next=/../x"), "http://target.test/go?next=/../x")
        self.assertEqual(self.url("GET item?id=1"), "http://target.test/static/item?id=1")
        self.assertEqual(self.url("GET //other.test/x"), "http://other.test/x")


class ReplayKeepsDotSegments(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = HTTPServer(("127.0.0.1", 0), _Handler)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.srv.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()

    def run_lfi(self, request):
        f = {"vuln_class": "lfi", "url": self.base + "/static/", "request": request}
        verifier.capture_exchange(f, verifier.default_fetch, _Scope())
        verifier.corroborate(f)
        return f

    def test_replay_with_requests(self):
        try:
            import requests  # noqa: F401
        except ImportError:
            self.skipTest("requests not installed")
        f = self.run_lfi("GET /static/../../etc/passwd HTTP/1.1")
        self.assertEqual(_Handler.seen[-1], "/static/../../etc/passwd")
        self.assertEqual(f["corroboration"], "confirmed", f["corroboration_signal"])

    def test_replay_with_the_stdlib(self):
        with mock.patch.dict(sys.modules, {"requests": None}):
            f = self.run_lfi("GET /static/../../etc/passwd HTTP/1.1")
        self.assertEqual(_Handler.seen[-1], "/static/../../etc/passwd")
        self.assertEqual(f["corroboration"], "confirmed", f["corroboration_signal"])

    def test_query_survives_the_replay(self):
        self.run_lfi("GET /static/../../etc/passwd?a=b%20c HTTP/1.1")
        self.assertEqual(_Handler.seen[-1], "/static/../../etc/passwd?a=b%20c")


if __name__ == "__main__":
    unittest.main()
