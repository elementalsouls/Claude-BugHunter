"""curl probes must run with -g and `--` so URL brackets/braces reach the host as-is.

Without -g, `[1-50]` / `{a,b}` expand one probe into many requests and
`?filter[name]=x` fails with rc=3 (bad range), so the URL is never probed.
This is probe reliability, not scope: the host is still scope-checked first.
"""
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

import osint
import recon


def _completed(stdout=""):
    return SimpleNamespace(stdout=stdout, stderr="", returncode=0)


class CurlGloboffTests(TestCase):
    def assert_globoff_argv(self, argv, url):
        self.assertEqual(argv[0], "curl")
        self.assertIn("--", argv, "URL must follow a `--` end-of-options marker")
        self.assertIn("-g", argv[1:argv.index("--")], "missing -g (--globoff) before `--`")
        self.assertEqual(argv.count("--"), 1)
        self.assertEqual(argv[argv.index("--") + 1], url)
        self.assertEqual(argv[-1], url)
        self.assertEqual(argv.index("--") + 2, len(argv))

    def test_recon_probe_passes_g_and_double_dash(self):
        for url in (
            "https://app.example.test/items?filter[name]=x",
            "https://app.example.test/{a,b}/x",
            "https://app.example.test/f[1-50].js",
        ):
            with self.subTest(url=url), patch("subprocess.run") as run:
                run.return_value = _completed("ok\n__ST__200__LOC__")
                self.assertEqual(recon._probe(url), (200, "ok\n"))
                self.assertEqual(run.call_count, 1)
                self.assert_globoff_argv(run.call_args[0][0], url)

    def test_osint_probe_passes_g_and_double_dash(self):
        calls = []

        def fake_run(cmd, **kwargs):
            calls.append(cmd)
            return _completed("HTTP/1.1 200 OK\r\n")

        with patch.object(osint.subprocess, "run", side_effect=fake_run):
            osint.probe("[::1]")
        self.assertTrue(calls)
        self.assert_globoff_argv(calls[0], "https://[::1]/")

    def test_osint_crtsh_passes_g_and_double_dash(self):
        calls = []

        def fake_run(cmd, **kwargs):
            calls.append(cmd)
            return _completed("[]")

        with patch.object(osint, "which", return_value=None), \
                patch.object(osint.subprocess, "run", side_effect=fake_run):
            osint.enumerate_subdomains("example.test", log=lambda *_: None)
        curl_calls = [c for c in calls if c[0] == "curl"]
        self.assertEqual(len(curl_calls), 1)
        self.assert_globoff_argv(curl_calls[0], "https://crt.sh/?q=%25.example.test&output=json")
