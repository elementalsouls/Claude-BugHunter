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


class DiffSurfaceGuardTests(unittest.TestCase):
    def _sample_manifest(self, target: str = "example.test") -> dict:
        return {
            "schema_version": "1.0",
            "target": target,
            "generated_at": "2026-11-29T00:00:00+00:00",
            "producers": ["cbh-recon/2.1.0"],
            "counts": {"subdomains": 1, "resolved": 1, "live": 1},
            "assets": [
                {
                    "host": target,
                    "ips": ["93.184.216.34"],
                    "url": f"https://{target}/",
                    "status": 200,
                    "server": "nginx",
                    "title": "Example",
                    "tech": [],
                    "source": "crtsh+httpx",
                }
            ],
            "ranked_surface": [
                {
                    "url": f"https://{target}/",
                    "host": target,
                    "bug_classes": [],
                    "priority": "P2",
                    "rationale": "standard web surface",
                }
            ],
            "secrets": [],
            "identity_fabric": {},
        }

    def test_surface_and_diff_reject_traversal_targets(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            escaped = root / "outside"
            escaped.mkdir()
            (escaped / "manifest.json").write_text(
                json.dumps(self._sample_manifest("outside")), encoding="utf-8"
            )
            recon_dir = root / "recon"
            recon_dir.mkdir()

            prev_cwd = Path.cwd()
            prev_root = cli.REPO_ROOT
            real_diffmod = cli._load_diff_engine()
            try:
                os.chdir(root)
                cli.REPO_ROOT = root
                with mock.patch.object(cli, "_load_diff_engine", return_value=real_diffmod):
                    for bad_target in ("../outside", "../../outside", "/tmp/evil", "host/sub"):
                        with self.subTest(target=bad_target):
                            err_surface = io.StringIO()
                            with redirect_stdout(io.StringIO()), redirect_stderr(err_surface):
                                rc_surface = cli.cmd_surface(argparse.Namespace(target=bad_target, manifest=None))
                            self.assertEqual(rc_surface, 1)
                            self.assertIn("invalid target", err_surface.getvalue())

                            err_diff = io.StringIO()
                            with redirect_stdout(io.StringIO()), redirect_stderr(err_diff):
                                rc_diff = cli.cmd_diff(
                                    argparse.Namespace(target=bad_target, manifest=None, no_save=False)
                                )
                            self.assertEqual(rc_diff, 1)
                            self.assertIn("invalid target", err_diff.getvalue())
                self.assertFalse((escaped / ".snapshots").exists())
                self.assertFalse((escaped / "REGRESSION.md").exists())
            finally:
                os.chdir(prev_cwd)
                cli.REPO_ROOT = prev_root

    def test_diff_treats_non_dict_snapshot_as_first_run_and_valid_target_works(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            tdir = root / "recon" / "example.test"
            snap_dir = tdir / ".snapshots"
            snap_dir.mkdir(parents=True)
            (tdir / "manifest.json").write_text(
                json.dumps(self._sample_manifest("example.test")), encoding="utf-8"
            )
            (snap_dir / "2026-11-28T000000Z.json").write_text("[]", encoding="utf-8")

            prev_cwd = Path.cwd()
            prev_root = cli.REPO_ROOT
            real_diffmod = cli._load_diff_engine()
            try:
                os.chdir(root)
                cli.REPO_ROOT = root
                err = io.StringIO()
                with mock.patch.object(cli, "_load_diff_engine", return_value=real_diffmod):
                    with redirect_stdout(io.StringIO()), redirect_stderr(err):
                        rc_diff = cli.cmd_diff(
                            argparse.Namespace(target="example.test", manifest=None, no_save=True)
                        )
                self.assertEqual(rc_diff, 0)
                self.assertIn("expected a JSON object", err.getvalue())
                self.assertTrue((tdir / "REGRESSION.md").is_file())

                with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
                    rc_surface = cli.cmd_surface(argparse.Namespace(target="example.test", manifest=None))
                self.assertEqual(rc_surface, 0)
            finally:
                os.chdir(prev_cwd)
                cli.REPO_ROOT = prev_root


if __name__ == "__main__":
    unittest.main()
