"""`cbh surface` / `cbh diff` resolve `recon/<target>/manifest.json` from a
user-supplied target. A traversal target (`../../outside`) must not escape the
`recon/` tree to read a manifest or write `.snapshots/`/`REGRESSION.md` elsewhere,
and a baseline snapshot that isn't a JSON object must be treated as a first run
rather than crash the diff. Reported in #308."""
import argparse
from contextlib import redirect_stderr, redirect_stdout
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest import mock

from cbh import cli


def _manifest(target="example.test"):
    return {
        "schema_version": "1.0",
        "target": target,
        "counts": {"subdomains": 1, "resolved": 1, "live": 1},
        "assets": [],
        "ranked_surface": [],
        "secrets": [],
        "identity_fabric": {},
    }


class DiffSurfaceGuardTests(unittest.TestCase):
    def test_surface_and_diff_reject_traversal_targets(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            escaped = root / "outside"
            escaped.mkdir()
            (escaped / "manifest.json").write_text(
                json.dumps(_manifest("outside")), encoding="utf-8")
            (root / "recon").mkdir()

            prev_cwd = Path.cwd()
            prev_root = cli.REPO_ROOT
            real_diffmod = cli._load_diff_engine()
            try:
                os.chdir(root)
                cli.REPO_ROOT = root
                with mock.patch.object(cli, "_load_diff_engine", return_value=real_diffmod):
                    for bad in ("../outside", "../../outside", "/tmp/evil", "host/sub"):
                        with self.subTest(target=bad):
                            err = io.StringIO()
                            with redirect_stdout(io.StringIO()), redirect_stderr(err):
                                rc = cli.cmd_surface(argparse.Namespace(target=bad, manifest=None))
                            self.assertEqual(rc, 1)
                            self.assertIn("invalid target", err.getvalue())

                            err = io.StringIO()
                            with redirect_stdout(io.StringIO()), redirect_stderr(err):
                                rc = cli.cmd_diff(
                                    argparse.Namespace(target=bad, manifest=None, no_save=False))
                            self.assertEqual(rc, 1)
                            self.assertIn("invalid target", err.getvalue())
                # nothing was written outside recon/
                self.assertFalse((escaped / ".snapshots").exists())
                self.assertFalse((escaped / "REGRESSION.md").exists())
            finally:
                os.chdir(prev_cwd)
                cli.REPO_ROOT = prev_root

    def test_diff_treats_non_dict_baseline_snapshot_as_first_run(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            target = "example.test"
            mdir = root / "recon" / target
            mdir.mkdir(parents=True)
            (mdir / "manifest.json").write_text(json.dumps(_manifest(target)), encoding="utf-8")
            snaps = mdir / ".snapshots"
            snaps.mkdir()
            # a corrupt / wrong-shape baseline: a JSON array, not an object
            (snaps / "2026-01-01T00-00-00Z.json").write_text("[]", encoding="utf-8")

            prev_cwd = Path.cwd()
            prev_root = cli.REPO_ROOT
            real_diffmod = cli._load_diff_engine()
            try:
                os.chdir(root)
                cli.REPO_ROOT = root
                err = io.StringIO()
                with mock.patch.object(cli, "_load_diff_engine", return_value=real_diffmod), \
                        redirect_stdout(io.StringIO()), redirect_stderr(err):
                    rc = cli.cmd_diff(
                        argparse.Namespace(target=target, manifest=None, no_save=True))
                self.assertEqual(rc, 0)
                self.assertNotIn("Traceback", err.getvalue())
            finally:
                os.chdir(prev_cwd)
                cli.REPO_ROOT = prev_root


if __name__ == "__main__":
    unittest.main()
