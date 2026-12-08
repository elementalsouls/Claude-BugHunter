"""#270 follow-up: a trailing note with no space before it must not defeat a rule.

`admin.example.com(internal)` and `10.9.0.0/16,corp` are annotations, but
`_normalize_rule` kept the whole string: the deny rule then matched nothing and
the excluded host stayed testable (fail open). A host or CIDR can never contain
`(`, `)`, `,` or `;`, so text from the first one is a note. A leading `[` is the
opening bracket of an IPv6 literal, not a note.

`_scope_from_md` had the same fail-open for a bracketed IPv6 deny bullet:
`- [2001:db8::1]` was skipped as placeholder text even though it names a host.
"""
import os
import tempfile
import unittest

from scope import Scope, _normalize_rule, _scope_from_md


def _scope_of(md):
    fd, path = tempfile.mkstemp(suffix=".md")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write(md)
    try:
        return _scope_from_md(path)
    finally:
        os.remove(path)


class NormalizeNoteTests(unittest.TestCase):
    def test_tight_parenthetical_note_is_dropped(self):
        self.assertEqual(_normalize_rule("admin.example.com(internal)"), "admin.example.com")
        self.assertEqual(_normalize_rule("*.example.com(no prod)"), "*.example.com")
        self.assertEqual(_normalize_rule("10.9.0.0/16(corp)"), "10.9.0.0/16")
        self.assertEqual(_normalize_rule("2001:db8::/32(corp)"), "2001:db8::/32")

    def test_tight_comma_and_semicolon_notes_are_dropped(self):
        self.assertEqual(_normalize_rule("10.9.0.0/16,corp"), "10.9.0.0/16")
        self.assertEqual(_normalize_rule("10.9.0.0/16;corp"), "10.9.0.0/16")
        self.assertEqual(_normalize_rule("admin.example.com, internal only"), "admin.example.com")
        self.assertEqual(_normalize_rule("admin.example.com; internal"), "admin.example.com")

    def test_tight_square_bracket_note_is_dropped_after_a_host(self):
        self.assertEqual(_normalize_rule("admin.example.com[internal]"), "admin.example.com")

    def test_bracketed_ipv6_is_not_a_note(self):
        self.assertEqual(_normalize_rule("[2001:db8::1]"), "2001:db8::1")
        self.assertEqual(_normalize_rule("[2001:db8::1]:443"), "2001:db8::1")
        self.assertEqual(_normalize_rule("[2001:db8::1](lab)"), "2001:db8::1")
        self.assertEqual(_normalize_rule("https://[2001:db8::1]:8443/x(lab)"), "2001:db8::1")

    def test_unbracketed_ipv6_still_parses(self):
        self.assertEqual(_normalize_rule("2001:db8::1"), "2001:db8::1")
        self.assertEqual(_normalize_rule("::"), "::")

    def test_whitespace_notes_still_work(self):
        self.assertEqual(_normalize_rule("admin.example.com (internal)"), "admin.example.com")
        self.assertEqual(_normalize_rule("10.9.0.0/16 (corp)"), "10.9.0.0/16")
        self.assertEqual(_normalize_rule("admin.example.com # internal"), "admin.example.com")

    def test_re_rule_keeps_parentheses(self):
        rule = r"re:^app\(internal\)\.example\.com$"
        self.assertEqual(_normalize_rule(rule), rule)


class DenyRuleTests(unittest.TestCase):
    def test_tight_note_host_deny_still_denies(self):
        s = Scope(["example.com"], ["admin.example.com(excluded)"])
        self.assertEqual(s.out_of_scope, ["admin.example.com"])
        self.assertFalse(s.in_scope_host("https://admin.example.com/"))

    def test_tight_note_wildcard_deny_still_denies(self):
        s = Scope(["*.example.com"], ["*.internal.example.com(corp)"])
        self.assertFalse(s.in_scope_host("https://x.internal.example.com/"))

    def test_tight_note_cidr_denies_still_deny(self):
        s = Scope(["10.0.0.0/8", "2001:db8::/32"],
                  ["10.9.0.0/16(corp)", "10.8.0.0/16,corp",
                   "2001:db8:9::/48(lab)"])
        self.assertFalse(s.in_scope_host("https://10.9.1.1/"))
        self.assertFalse(s.in_scope_host("https://10.8.1.1/"))
        self.assertFalse(s.in_scope_host("http://[2001:db8:9::1]/"))

    def test_tight_note_on_bracketed_ipv6_deny(self):
        s = Scope(["2001:db8::/32"], ["[2001:db8:9::1](lab)"])
        self.assertEqual(s.out_of_scope, ["2001:db8:9::1"])
        self.assertFalse(s.in_scope_host("http://[2001:db8:9::1]/"))

    def test_tight_note_on_comma_separated_deny(self):
        s = Scope(["example.com"], ["admin.example.com, internal only"])
        self.assertFalse(s.in_scope_host("https://admin.example.com/"))

    def test_tight_note_on_in_scope_rule_is_admitted(self):
        s = Scope(["app.example.com(main)"])
        self.assertEqual(s.in_scope, ["app.example.com"])
        self.assertTrue(s.in_scope_host("https://app.example.com/"))


class ScopeMdTests(unittest.TestCase):
    def test_tight_notes_deny_through_scope_md(self):
        s = _scope_of("""# Scope

## In scope

- example.com
- 10.0.0.0/8
- 2001:db8::/32

## Out of scope

- admin.example.com(excluded)
- 10.9.0.0/16(corp)
- 2001:db8:9::/48(lab)
""")
        self.assertEqual(s.out_of_scope,
                         ["admin.example.com", "10.9.0.0/16", "2001:db8:9::/48"])
        self.assertFalse(s.in_scope_host("https://admin.example.com/"))
        self.assertFalse(s.in_scope_host("https://10.9.1.1/"))
        self.assertFalse(s.in_scope_host("http://[2001:db8:9::1]/"))

    def test_bracketed_ipv6_deny_is_not_placeholder_text(self):
        s = _scope_of("""## In scope

- 2001:db8::/32

## Out of scope

- [2001:db8:9::1]
- [2001:db8:a::1](lab)
""")
        self.assertEqual(s.out_of_scope, ["2001:db8:9::1", "2001:db8:a::1"])
        self.assertFalse(s.in_scope_host("http://[2001:db8:9::1]/"))
        self.assertFalse(s.in_scope_host("http://[2001:db8:a::1]/"))

    def test_bracketed_ipv6_deny_with_port(self):
        s = _scope_of("""## In scope

- 2001:db8::/32

## Out of scope

- [2001:db8:9::1]:443
""")
        self.assertEqual(s.out_of_scope, ["2001:db8:9::1"])
        self.assertFalse(s.in_scope_host("http://[2001:db8:9::1]/"))

    def test_markdown_link_target_is_not_treated_as_the_asset(self):
        # The label is the asset; the link target's host (example.com) must not
        # become a rule. The label is still denied rather than dropped.
        s = _scope_of("""## Out of scope

- [2001:db8:9::1](https://example.com/asset)
""")
        self.assertEqual(s.out_of_scope, ["2001:db8:9::1"])

    def test_placeholders_are_still_skipped(self):
        s = _scope_of("""## Out of scope

- (paste OOS list here)
- [paste here]
- [2001:db8::1
""")
        self.assertEqual(s.out_of_scope, [])


if __name__ == "__main__":
    unittest.main()
