"""A negative --max-hunts used to slice the worklist from the end (`wl[:-1]`),
so `--max-hunts -1` quietly skipped the last item instead of failing."""
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ENGINE_DIR = Path(__file__).resolve().parent


def run_engine(base, *extra):
    return subprocess.run(
        [sys.executable, str(ENGINE_DIR / "engine.py"), "--mock", "--hunt",
         "--scope", str(ENGINE_DIR / "engagement.example.json"), "--base", base, *extra],
        capture_output=True, text=True, check=False,
    )


class MaxHuntsArgumentTests(unittest.TestCase):
    def test_negative_max_hunts_fails_before_creating_state(self):
        with tempfile.TemporaryDirectory() as base:
            result = run_engine(base, "--max-hunts", "-1")
            self.assertEqual(result.returncode, 2, result.stderr)
            self.assertIn("--max-hunts", result.stderr)
            self.assertEqual(list(Path(base).iterdir()), [])

    def test_zero_max_hunts_is_allowed(self):
        with tempfile.TemporaryDirectory() as base:
            result = run_engine(base, "--max-hunts", "0")
            self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()
