"""subprocess call sites must decode tool output as UTF-8 with replacement.

Without explicit encoding/errors, subprocess.run decodes strictly with the
locale codec. One byte it cannot decode (for example Latin-1 0xE9 on a UTF-8
host) raises UnicodeDecodeError inside subprocess.run — and the call sites'
except blocks swallow it, so the tool's output is silently lost, not merely
mangled. These tests pin encoding="utf-8" and errors="replace" at all six
call sites (osint._run, osint._run_stdin, osint._pd_httpx, recon._gau_urls,
recon._katana_urls, recon._probe) and run one real bad byte through
osint._run, without touching the network.
"""
import sys
import types
import unittest
from unittest import mock

import osint
import recon
from scope import Scope


def _recording_run(calls):
    def fake(args, **kw):
        calls.append(kw)
        return types.SimpleNamespace(stdout="", stderr="")
    return fake


class SubprocessEncodingTests(unittest.TestCase):
    def test_osint_run_keeps_output_with_a_non_utf8_byte(self):
        cmd = [sys.executable, "-c",
               r"import sys; sys.stdout.buffer.write(b'a\n\xe9\nb\n')"]
        self.assertEqual(osint._run(cmd).splitlines(), ["a", "\ufffd", "b"])

    def test_osint_run_passes_utf8(self):
        calls = []
        with mock.patch("subprocess.run", side_effect=_recording_run(calls)):
            osint._run(["subfinder", "-d", "example.com", "-silent"])
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0].get("encoding"), "utf-8")
        self.assertEqual(calls[0].get("errors"), "replace")

    def test_osint_run_stdin_passes_utf8(self):
        calls = []
        with mock.patch("subprocess.run", side_effect=_recording_run(calls)):
            osint._run_stdin(["tool"], "payload")
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0].get("encoding"), "utf-8")
        self.assertEqual(calls[0].get("errors"), "replace")

    def test_gau_urls_passes_utf8(self):
        scope = Scope(["app.example.com"], seeds=["https://app.example.com/"])
        calls = []
        with mock.patch.object(recon, "which", return_value="/usr/bin/gau"), \
             mock.patch("subprocess.run", side_effect=_recording_run(calls)):
            recon._gau_urls(scope, log=lambda *a: None)
        self.assertTrue(calls, "gau was never invoked")
        for kw in calls:
            self.assertEqual(kw.get("encoding"), "utf-8")
            self.assertEqual(kw.get("errors"), "replace")

    def test_pd_httpx_passes_utf8(self):
        calls = []
        with mock.patch.object(osint, "which", return_value="/usr/bin/httpx-toolkit"), \
             mock.patch("subprocess.run", side_effect=_recording_run(calls)):
            osint._pd_httpx()
        self.assertTrue(calls, "httpx-toolkit -version was never invoked")
        for kw in calls:
            self.assertEqual(kw.get("encoding"), "utf-8")
            self.assertEqual(kw.get("errors"), "replace")

    def test_katana_urls_passes_utf8(self):
        scope = Scope(["app.example.com"], seeds=["https://app.example.com/"])
        calls = []
        with mock.patch.object(recon, "which", return_value="/usr/bin/katana"), \
             mock.patch("subprocess.run", side_effect=_recording_run(calls)):
            recon._katana_urls(scope, log=lambda *a: None)
        self.assertTrue(calls, "katana was never invoked")
        for kw in calls:
            self.assertEqual(kw.get("encoding"), "utf-8")
            self.assertEqual(kw.get("errors"), "replace")

    def test_probe_passes_utf8(self):
        calls = []
        with mock.patch("subprocess.run", side_effect=_recording_run(calls)):
            recon._probe("http://app.example.com/")
        self.assertTrue(calls, "curl probe was never invoked")
        for kw in calls:
            self.assertEqual(kw.get("encoding"), "utf-8")
            self.assertEqual(kw.get("errors"), "replace")


if __name__ == "__main__":
    unittest.main()
