"""skill_map.tech_skills must match a versioned tech fingerprint.

Recon stores tech as raw fingerprints. With httpx-toolkit installed (the
preferred probe) a name carries its version after a colon ("WordPress:6.3.1",
"Next.js:13.4.12"); the curl fallback stores header values such as
"PHP/8.1.2". tech_skills looked the raw string up in TECH_SKILL, so a
versioned fingerprint never matched and the tech-specific skills were missing
from the arsenal map and from every --hunt agent's skill list.
"""
import unittest
from unittest import mock

import skill_map as SM

ALL = {s for skills in SM.TECH_SKILL.values() for s in skills}


class TechSkillsVersioned(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch.object(SM, "_present", return_value=ALL)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_httpx_colon_version(self):
        self.assertEqual(SM.tech_skills(["Next.js:13.4.12"]), ["hunt-nextjs"])
        self.assertEqual(SM.tech_skills(["WordPress:6.3.1"]), ["hunt-sqli", "hunt-idor"])

    def test_header_slash_version(self):
        self.assertEqual(SM.tech_skills(["Next.js/14.0.3"]), ["hunt-nextjs"])
        self.assertEqual(SM.tech_skills(["Laravel/10.1 (PHP)"]), ["hunt-laravel"])

    def test_space_version(self):
        self.assertEqual(SM.tech_skills(["Jenkins 2.414"]), ["hunt-cicd"])

    def test_bare_names_unchanged(self):
        self.assertEqual(SM.tech_skills(["next.js", "ASP.NET", "GitHub Actions"]),
                         ["hunt-nextjs", "hunt-aspnet", "hunt-cicd"])

    def test_unknown_and_empty(self):
        self.assertEqual(SM.tech_skills(["Nginx:1.18.0", "", None]), [])
        self.assertEqual(SM.tech_skills(None), [])

    def test_dedup_across_versions(self):
        self.assertEqual(SM.tech_skills(["Next.js:13.4.12", "Next.js", "next.js/14"]),
                         ["hunt-nextjs"])


if __name__ == "__main__":
    unittest.main()
