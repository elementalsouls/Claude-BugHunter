"""cbh classify must not read "cli", "test" or "dev" inside a longer path word.

URL_PATTERN_TO_SKILLS matched `/cli` in /clients and /clinic (pointing at
hunt-rce for the Jenkins CLI CVE), and `/test` and `/dev` in /testimonials,
/devices and /developers (hunt-auth-bypass). The same matches feed the
bug_classes of every host in the recon manifest.
"""
import unittest

from cbh import cli


def _pattern_hits(url):
    """Skills matched via a URL-pattern rationale (not the looser keyword signal)."""
    matches = cli.classify_url(url)["matches"]
    return {s for s, why in matches.items() if any("URL matches" in w for w in why)}


class ClassifyPathWordEndTests(unittest.TestCase):
    def test_cli_inside_a_word_is_not_the_jenkins_cli(self):
        for url in ("https://crm.acme.test/api/clients", "https://acme.test/clinic",
                    "https://acme.test/click?id=1"):
            self.assertNotIn("hunt-rce", _pattern_hits(url), url)

    def test_test_and_dev_inside_a_word_are_not_admin_surface(self):
        for url in ("https://acme.test/testimonials", "https://acme.test/devices/list",
                    "https://acme.test/developers"):
            self.assertNotIn("hunt-auth-bypass", _pattern_hits(url), url)

    def test_jenkins_cli_still_matches(self):
        for url in ("https://ci.acme.test/cli", "https://ci.acme.test/jenkins/cli?remoting=false",
                    "https://ci.acme.test/cli/"):
            self.assertIn("hunt-rce", _pattern_hits(url), url)

    def test_real_test_and_dev_paths_still_match(self):
        for url in ("https://acme.test/dev", "https://acme.test/dev/api", "https://acme.test/test",
                    "https://acme.test/tests/1", "https://acme.test/testing", "https://acme.test/dev-tools",
                    "https://acme.test/DEV"):
            self.assertIn("hunt-auth-bypass", _pattern_hits(url), url)

    def test_other_admin_words_keep_matching_as_prefixes(self):
        for url in ("https://acme.test/administrator", "https://acme.test/debugger",
                    "https://acme.test/internal-api"):
            self.assertIn("hunt-auth-bypass", _pattern_hits(url), url)


if __name__ == "__main__":
    unittest.main()
