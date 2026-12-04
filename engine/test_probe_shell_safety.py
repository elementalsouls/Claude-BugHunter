"""A discovered URL is attacker-controlled: a tested site's form `action` can
carry `$(...)` or backticks, and the engine drops that URL into a double-quoted
`curl` probe string that the operator copies and the `--hunt` agent runs under
bypassPermissions. Inside double quotes the shell still expands `$`, backticks,
and `\\`, so the planted command executes on the operator's machine. The probe
builder must neutralize those characters while leaving the URL something curl
can still send. Reported in GHSA-pmmw-qpcm-xcgj (@giri-kondisetty)."""
import unittest

from skill_map import probe_for


class ProbeShellSafetyTests(unittest.TestCase):
    def test_command_substitution_is_defanged(self):
        p = probe_for("auth-bypass", "http://127.0.0.1/api/profile$(touch MARKER_RAN)")
        self.assertNotIn("$(touch MARKER_RAN)", p)   # no live subshell
        self.assertIn("%24(touch MARKER_RAN)", p)     # inert, still a URL curl sends

    def test_backticks_are_defanged(self):
        p = probe_for("idor", "http://x/`id`")
        self.assertNotIn("`id`", p)
        self.assertIn("%60id%60", p)

    def test_embedded_doublequote_cannot_break_out(self):
        p = probe_for("auth-bypass", 'http://x/a";touch M;"')
        self.assertNotIn('";touch M;"', p)

    def test_clean_url_is_unchanged(self):
        p = probe_for("auth-bypass", "http://x/api?id=1")
        self.assertIn('curl -s "http://x/api?id=1"', p)

    def test_our_own_payloads_still_emitted(self):
        # the svg/ssti payloads we append live inside the dquotes and are safe;
        # the fix must not strip them.
        self.assertIn("<svg/onload=alert(1)>", probe_for("xss", "http://x/?q=FUZZ"))
        self.assertIn("169.254.169.254", probe_for("ssrf", "http://x/?u=FUZZ"))


if __name__ == "__main__":
    unittest.main()
