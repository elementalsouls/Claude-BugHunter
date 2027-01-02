"""run_cmd must decode non-UTF-8 output with replacement instead of raising."""
import sys
import unittest

from cbh import cli


class RunCmdEncodingTest(unittest.TestCase):
    def test_non_utf8_line_is_replaced_not_raised(self):
        code = "import sys; sys.stdout.buffer.write(b'a\\n\\xe9\\nb\\n')"
        rc, out, err = cli.run_cmd([sys.executable, "-c", code])
        self.assertEqual(rc, 0)
        self.assertEqual(out.splitlines(), ["a", "\ufffd", "b"])


if __name__ == "__main__":
    unittest.main()
