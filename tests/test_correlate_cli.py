"""CLI tests for `cbh correlate` preview vs --record behavior."""
import argparse
import contextlib
import io
import os
import shutil
import tempfile
import unittest
from unittest import mock

import memory
from cbh import cli


class CorrelateCliTests(unittest.TestCase):
    def setUp(self):
        self._prev_dir = os.environ.get("BUGHUNTER_MEMORY_DIR")
        self.d = tempfile.mkdtemp()
        os.environ["BUGHUNTER_MEMORY_DIR"] = self.d

    def tearDown(self):
        shutil.rmtree(self.d, ignore_errors=True)
        if self._prev_dir is None:
            os.environ.pop("BUGHUNTER_MEMORY_DIR", None)
        else:
            os.environ["BUGHUNTER_MEMORY_DIR"] = self._prev_dir

    def _run_correlate(self, tokens="-", record=False, stdin_text=None):
        args = argparse.Namespace(tokens=tokens, record=record, dir=self.d)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            if stdin_text is not None:
                with mock.patch("sys.stdin", io.StringIO(stdin_text)):
                    rc = cli.cmd_correlate(args)
            else:
                rc = cli.cmd_correlate(args)
        return rc, buf.getvalue()

    def test_preview_does_not_consume_callback_before_record(self):
        memory.record_plant(
            "eng-1",
            "app.example.test",
            "cbh-canary-1",
            vuln_class="xss",
            sink="comment",
            url="https://app.example.test/post",
        )
        tokens_file = os.path.join(self.d, "observed.txt")
        with open(tokens_file, "w", encoding="utf-8") as fh:
            fh.write("cbh-canary-1\n")

        # 1. Preview mode (no --record): prints match, writes neither ledger file.
        rc1, out1 = self._run_correlate(tokens=tokens_file, record=False)
        self.assertEqual(rc1, 0)
        self.assertIn("cbh-canary-1", out1)
        self.assertIn("use --record to file them", out1)
        self.assertFalse(os.path.exists(os.path.join(self.d, "callbacks.jsonl")))
        self.assertFalse(os.path.exists(os.path.join(self.d, "findings.jsonl")))
        self.assertEqual([p["canary"] for p in memory.pending_plants()], ["cbh-canary-1"])

        # 2. Follow-up --record run: matches and writes both callbacks and findings.
        rc2, out2 = self._run_correlate(tokens=tokens_file, record=True)
        self.assertEqual(rc2, 0)
        self.assertIn("cbh-canary-1", out2)
        self.assertIn("recorded to the ledger", out2)
        callbacks = memory._read(os.path.join(self.d, "callbacks.jsonl"))
        findings = memory._read(os.path.join(self.d, "findings.jsonl"))
        self.assertEqual(len(callbacks), 1)
        self.assertEqual(callbacks[0]["canary"], "cbh-canary-1")
        self.assertEqual(len(findings), 1)
        self.assertEqual(findings[0]["host"], "app.example.test")
        self.assertEqual(memory.pending_plants(), [])

        # 3. Third --record run: idempotent, 0 new matches, no duplicate rows.
        rc3, out3 = self._run_correlate(tokens=tokens_file, record=True)
        self.assertEqual(rc3, 0)
        self.assertIn("No new callbacks matched. 0 plant(s) still outstanding.", out3)
        self.assertEqual(len(memory._read(os.path.join(self.d, "callbacks.jsonl"))), 1)
        self.assertEqual(len(memory._read(os.path.join(self.d, "findings.jsonl"))), 1)

    def test_stdin_preview_and_missing_file(self):
        memory.record_plant("eng-1", "app.example.test", "cbh-stdin-1", url="https://app.example.test/x")
        rc, out = self._run_correlate(tokens="-", record=False, stdin_text="cbh-stdin-1\n")
        self.assertEqual(rc, 0)
        self.assertIn("cbh-stdin-1", out)
        self.assertFalse(os.path.exists(os.path.join(self.d, "callbacks.jsonl")))

        rc_missing, out_missing = self._run_correlate(
            tokens=os.path.join(self.d, "does-not-exist.txt"), record=False
        )
        self.assertEqual(rc_missing, 2)
        self.assertIn("tokens file not found", out_missing)


if __name__ == "__main__":
    unittest.main()
