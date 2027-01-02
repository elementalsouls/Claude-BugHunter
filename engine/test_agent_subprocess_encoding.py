"""run_agent must survive non-UTF-8 bytes in CLI output instead of losing it."""
import subprocess
import sys
import unittest
from unittest.mock import patch

import agent

real_run = subprocess.run


def fake(cmd, **kw):
    code = "import sys; sys.stdout.buffer.write(b'{\"result\": \"caf\\xe9\"}')"
    return real_run([sys.executable, "-c", code], **kw)


class RunAgentEncodingTest(unittest.TestCase):
    def test_non_utf8_byte_is_replaced_not_raised(self):
        with patch.object(agent.subprocess, "run", side_effect=fake):
            r = agent.run_agent("Synthetic task")
        self.assertEqual(r["result"], "caf\ufffd")
        self.assertIsNone(r["error"])


if __name__ == "__main__":
    unittest.main()
