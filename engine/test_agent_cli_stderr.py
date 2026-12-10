"""run_agent must say why the `claude` CLI failed when it never printed JSON.

A bad option, an unknown model or a logged-out CLI exits non-zero with the reason
on stderr and nothing on stdout. The engine used to log only the JSON parser's
"Expecting value: line 1 column 1 (char 0)" for every hunt and validate agent.
"""
import json
import subprocess
import unittest
from unittest.mock import patch

import agent


def _run(returncode, stdout="", stderr=""):
    completed = subprocess.CompletedProcess(args=["claude"], returncode=returncode,
                                            stdout=stdout, stderr=stderr)
    with patch.object(agent.subprocess, "run", return_value=completed):
        return agent.run_agent("Synthetic task")


class CliStderrTests(unittest.TestCase):
    def test_stderr_reason_reaches_the_error(self):
        r = _run(1, stderr="error: option '--max-turns <turns>' argument 'x' is invalid. "
                           "must be a number\n")
        self.assertEqual(r["error"], "exit:1: error: option '--max-turns <turns>' argument "
                                     "'x' is invalid. must be a number")
        self.assertNotIn("Expecting value", r["error"])

    def test_last_non_blank_stderr_line_is_used(self):
        r = _run(1, stderr="warning: something minor\nInvalid API key - please log in\n\n")
        self.assertEqual(r["error"], "exit:1: Invalid API key - please log in")

    def test_long_stderr_line_is_trimmed(self):
        r = _run(2, stderr="x" * 1000)
        self.assertEqual(r["error"], "exit:2: " + "x" * 200)

    def test_plain_text_stdout_is_kept_when_stderr_is_empty(self):
        r = _run(1, stdout="Not logged in. Run claude login.\n")
        self.assertEqual(r["error"], "exit:1: Not logged in. Run claude login.")
        self.assertEqual(r["result"], "Not logged in. Run claude login.\n")

    def test_zero_exit_without_json_is_still_an_error(self):
        self.assertEqual(_run(0)["error"], "parse:no JSON on stdout")
        self.assertEqual(_run(0, stderr="boom")["error"], "parse:no JSON on stdout: boom")

    def test_nonzero_exit_with_no_output_keeps_the_exit_code(self):
        self.assertEqual(_run(3)["error"], "exit:3")

    def test_json_output_is_unchanged(self):
        r = _run(0, stdout=json.dumps({"result": "done", "total_cost_usd": 0.1}),
                 stderr="noise on stderr")
        self.assertIsNone(r["error"])
        self.assertEqual(r["result"], "done")


if __name__ == "__main__":
    unittest.main()
