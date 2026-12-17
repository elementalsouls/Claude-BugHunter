import os
from pathlib import Path
import subprocess
import tempfile
import unittest


REPO = Path(__file__).resolve().parents[1]


def run(script, tmp, *args):
    return subprocess.run(
        ["bash", str(REPO / "scripts" / script), *args],
        capture_output=True,
        text=True,
        cwd=REPO,
        env={**os.environ, "HOME": tmp, "USERPROFILE": tmp},
        timeout=120,
    )


class InstallerBackupPathTest(unittest.TestCase):
    def test_symlinked_skill_dir_is_replaced_not_nested_into(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            skills = home / ".claude/skills"
            skills.mkdir(parents=True)
            shared = home / "shared"
            shared.mkdir()
            (skills / "hunt-xss").symlink_to(shared, target_is_directory=True)

            result = run("install.sh", tmp, "--no-shell")
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

            self.assertFalse((shared / "hunt-xss").exists())
            installed = skills / "hunt-xss"
            self.assertTrue(installed.is_dir() and not installed.is_symlink())
            backups = list((home / ".claude/install-backups").rglob("hunt-xss"))
            self.assertTrue(any(p.is_symlink() for p in backups))

    def test_community_skill_backup_is_outside_the_loading_path(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            skill = home / ".claude/skills/bug-bounty"
            skill.mkdir(parents=True)
            (skill / "SKILL.md").write_text("custom toolkit\n", encoding="utf-8")
            stub = home / "security-research/community-skills/claude-bug-bounty"
            stub.mkdir(parents=True)
            installer = stub / "install.sh"
            installer.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
            installer.chmod(0o755)

            result = run("install-community-skills.sh", tmp)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

            backups = list((home / ".claude/install-backups").glob("bug-bounty.backup-*"))
            self.assertEqual(len(backups), 1)
            self.assertEqual(list((home / ".claude/skills").glob("bug-bounty.backup-*")), [])
            self.assertIn("custom toolkit", (backups[0] / "SKILL.md").read_text(encoding="utf-8"))

    def test_powershell_backup_uses_outside_path(self):
        text = (REPO / "scripts/install-community-skills.ps1").read_text(encoding="utf-8")
        self.assertIn(".claude\\install-backups", text)
        self.assertNotIn('"$bbSkill.backup-', text)


if __name__ == "__main__":
    unittest.main()
