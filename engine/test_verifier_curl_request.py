"""The verifier must replay a hunt finding whose winning request is a curl command.

The hunt agent is told to work curl-first and only has Bash(curl:*) as a shell
tool, so its `request` is usually `curl -s 'https://host/path?x=...'`, not an
HTTP request line. parse_get only matched `GET <target>`, so every curl-form
finding was skipped as "non-idempotent-request" and corroborated n/a: the
evidence capture never ran on the requests the engine actually produces.

A curl command is accepted only when it is one plain GET: exactly one URL, no
body/upload/HEAD flag, and no -X other than GET. Everything else still skips.
"""
import unittest

import verifier
from test_verifier import _Fetch, _Scope

BASE = "https://target.test/f"


class ParseCurlGet(unittest.TestCase):
    def url(self, req):
        parsed = verifier.parse_get(req, BASE)
        return parsed[0] if parsed else None

    def test_plain_curl_get(self):
        self.assertEqual(self.url("curl -s 'https://target.test/f?file=../../etc/passwd'"),
                         "https://target.test/f?file=../../etc/passwd")
        self.assertEqual(self.url('curl -sk "https://target.test/x?q=1&r=2"'),
                         "https://target.test/x?q=1&r=2")
        self.assertEqual(self.url("curl https://target.test/x"), "https://target.test/x")

    def test_request_line_is_get(self):
        self.assertEqual(verifier.parse_get("curl -s https://target.test/x", BASE)[1],
                         "GET https://target.test/x")

    def test_options_with_values_are_skipped(self):
        self.assertEqual(self.url("curl -s -H 'Authorization: Bearer x' -A ua -b 'a=1' "
                                  "https://target.test/x"), "https://target.test/x")
        self.assertEqual(self.url("curl --header='X-A: 1' --max-time 10 https://target.test/x"),
                         "https://target.test/x")
        self.assertEqual(self.url("curl -sH 'X-A: 1' https://target.test/x"), "https://target.test/x")
        self.assertEqual(self.url("curl --url https://target.test/x"), "https://target.test/x")

    def test_explicit_get_method_is_allowed(self):
        self.assertEqual(self.url("curl -X GET https://target.test/x"), "https://target.test/x")
        self.assertEqual(self.url("curl --request=get https://target.test/x"), "https://target.test/x")

    def test_non_get_is_never_replayed(self):
        for req in ("curl -X POST https://target.test/x",
                    "curl -XPOST https://target.test/x",
                    "curl -sXDELETE https://target.test/x",
                    "curl --request PUT https://target.test/x",
                    "curl -d 'a=1' https://target.test/x",
                    "curl --data-raw '{}' https://target.test/x",
                    "curl --json '{}' https://target.test/x",
                    "curl -F f=@x https://target.test/x",
                    "curl -T file https://target.test/x",
                    "curl -I https://target.test/x",
                    "curl -G -d q=1 https://target.test/x"):
            self.assertIsNone(verifier.parse_get(req, BASE), req)

    def test_ambiguous_or_unparseable(self):
        self.assertIsNone(verifier.parse_get("curl https://target.test/a https://target.test/b", BASE))
        self.assertIsNone(verifier.parse_get("curl -s", BASE))
        self.assertIsNone(verifier.parse_get("curl 'https://target.test/x", BASE))   # unbalanced quote

    def test_shell_tail_is_ignored(self):
        self.assertEqual(self.url("curl -s https://target.test/x | jq ."), "https://target.test/x")
        self.assertEqual(self.url("curl -s https://target.test/x > out.html"), "https://target.test/x")
        self.assertEqual(self.url("$ curl -s \\\n  'https://target.test/x?a=1'"),
                         "https://target.test/x?a=1")

    def test_schemeless_url_is_http_not_relative(self):
        self.assertEqual(self.url("curl target.test/x"), "http://target.test/x")

    def test_request_line_forms_unchanged(self):
        self.assertEqual(self.url("GET /f?x=1"), "https://target.test/f?x=1")
        self.assertIsNone(verifier.parse_get("POST /f", BASE))
        self.assertIsNone(verifier.parse_get("curling is fun", BASE))


class CaptureCurlFinding(unittest.TestCase):
    def test_lfi_curl_finding_is_replayed_and_confirmed(self):
        url = "https://target.test/f?file=../../etc/passwd"
        fetch = _Fetch({url: (200, {}, None, "root:x:0:0:root:/root:/bin/bash")})
        f = {"vuln_class": "lfi", "url": "https://target.test/f",
             "request": f"curl -s '{url}'"}
        verifier.capture_exchange(f, fetch, _Scope())
        verifier.corroborate(f)
        self.assertTrue(f["exchange"].get("replayed"), f["exchange"])
        self.assertEqual(fetch.calls, [("GET", url)])
        self.assertEqual(f["corroboration"], "confirmed")

    def test_curl_to_out_of_scope_host_is_not_fetched(self):
        fetch = _Fetch({})
        f = {"vuln_class": "lfi", "url": "https://target.test/f",
             "request": "curl -s https://evil.test/f"}
        verifier.capture_exchange(f, fetch, _Scope())
        self.assertEqual(f["exchange"]["skipped"], "out-of-scope")
        self.assertEqual(fetch.calls, [])

    def test_curl_post_is_not_fetched(self):
        fetch = _Fetch({})
        f = {"vuln_class": "sqli", "url": "https://target.test/f",
             "request": "curl -s -X POST -d \"id=1'\" https://target.test/f"}
        verifier.capture_exchange(f, fetch, _Scope())
        self.assertEqual(f["exchange"]["skipped"], "non-idempotent-request")
        self.assertEqual(fetch.calls, [])


if __name__ == "__main__":
    unittest.main()
