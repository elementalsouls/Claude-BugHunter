import json
import subprocess
import unittest
from unittest.mock import patch

import agent


class AgentResultTests(unittest.TestCase):
    def run_result(self, returncode, **payload):
        completed = subprocess.CompletedProcess(
            args=["claude"], returncode=returncode,
            stdout=json.dumps(payload), stderr="",
        )
        with patch.object(agent.subprocess, "run", return_value=completed):
            return agent.run_agent("Synthetic task")

    def test_cli_error_result_remains_retryable(self):
        result = self.run_result(
            1, is_error=True, subtype="error_max_turns", total_cost_usd=0.01,
        )
        self.assertEqual(result["error"], "error_max_turns")
        self.assertEqual(result["cost_usd"], 0.01)

    def test_nonzero_exit_with_success_shaped_output_is_an_error(self):
        result = self.run_result(1, result="Partial output", is_error=False)
        self.assertEqual(result["error"], "exit:1")

    def test_api_error_with_zero_exit_is_an_error(self):
        result = self.run_result(0, result="API error", is_error=True)
        self.assertEqual(result["error"], "agent-error")

    def test_preserves_success_and_rate_limit_classification(self):
        self.assertIsNone(self.run_result(0, result="Completed")["error"])
        result = self.run_result(1, result="Usage limit reached", is_error=True)
        self.assertEqual(result["error"], "rate-limited")

    def test_verdict_that_mentions_a_usage_limit_is_not_a_rate_limit(self):
        # A business-logic finding names the limit it bypassed. That answer is
        # the agent's real work, not the CLI's own usage-limit message.
        for evidence in ("coupon usage limit bypassed via race: 20/20 redemptions accepted",
                         "no session limit enforced: 500 parallel sessions accepted"):
            verdict = {"vulnerable": True, "severity": "high", "evidence": evidence}
            reply = "Tested the endpoint.\n```json\n" + json.dumps(verdict) + "\n```"
            result = self.run_result(0, result=reply, is_error=False, total_cost_usd=0.2)
            self.assertIsNone(result["error"])
            self.assertEqual(result["cost_usd"], 0.2)
            self.assertEqual(agent.extract_json(result["result"]), verdict)

    def test_cli_usage_limit_text_without_a_verdict_stays_rate_limited(self):
        # The CLI can report its own limit in a success-shaped envelope.
        result = self.run_result(0, result="Claude AI usage limit reached|1700000000", is_error=False)
        self.assertEqual(result["error"], "rate-limited")
        result = self.run_result(0, result="Session limit reached", is_error=True)
        self.assertEqual(result["error"], "rate-limited")
        # A run the CLI reports as failed is still its limit, whatever it printed first.
        partial = '```json\n{"vulnerable": false}\n```\nUsage limit reached'
        self.assertEqual(self.run_result(0, result=partial, is_error=True)["error"], "rate-limited")
        self.assertEqual(self.run_result(1, result=partial, is_error=False)["error"], "rate-limited")
