"""`cbh diff` must flag a credential rotated inside the same bundle.

secret_scan.py records {pattern, severity, category, match, source, line}. The
diff keyed secrets on pattern|source|category only, so a new AWS key that
replaced the old one in the same app.js matched the baseline and was never
reported under "New flagged secrets".
"""
import unittest

import diff

SRC = "https://cdn.shop.test/static/app.js"


def _secret(match=None, pattern="aws_access_key", source=SRC):
    s = {"pattern": pattern, "severity": "critical", "category": "cloud", "source": source}
    if match is not None:
        s["match"] = match
    return s


def _m(*secrets):
    return {"target": "shop.test", "secrets": list(secrets)}


class RotatedSecretTests(unittest.TestCase):
    def test_rotated_key_in_same_source_is_new(self):
        d = diff.diff_manifests(_m(_secret("EXAMPLE-KEY-OLD-0001")),
                                _m(_secret("EXAMPLE-KEY-NEW-0002")))
        self.assertEqual(d["counts"]["new_secrets"], 1)
        self.assertEqual(d["new_secrets"][0]["match"], "EXAMPLE-KEY-NEW-0002")
        self.assertTrue(diff.has_signal(d))
        self.assertIn("New flagged secrets (1)", diff.format_diff_report(d))

    def test_second_key_added_next_to_the_first_is_new(self):
        old = _secret("EXAMPLE-KEY-OLD-0001")
        d = diff.diff_manifests(_m(old), _m(old, _secret("EXAMPLE-KEY-NEW-0002")))
        self.assertEqual([s["match"] for s in d["new_secrets"]], ["EXAMPLE-KEY-NEW-0002"])

    def test_same_key_seen_again_is_not_new(self):
        s = _secret("EXAMPLE-KEY-OLD-0001")
        d = diff.diff_manifests(_m(s), _m(dict(s, line=42)))
        self.assertEqual(d["counts"]["new_secrets"], 0)

    def test_baseline_without_match_does_not_reflag_known_secrets(self):
        # A snapshot written from a manifest with no `match` still covers its
        # pattern|source|category: upgrading must not re-flag every secret.
        d = diff.diff_manifests(_m(_secret()), _m(_secret("EXAMPLE-KEY-OLD-0001")))
        self.assertEqual(d["counts"]["new_secrets"], 0)

    def test_rows_without_match_keep_the_old_identity(self):
        d = diff.diff_manifests(_m(_secret()), _m(_secret()))
        self.assertEqual(d["counts"]["new_secrets"], 0)
        d = diff.diff_manifests(_m(_secret()), _m(_secret(source="https://cdn.shop.test/b.js")))
        self.assertEqual(d["counts"]["new_secrets"], 1)

    def test_report_never_prints_the_secret_value(self):
        d = diff.diff_manifests(_m(_secret("EXAMPLE-KEY-OLD-0001")),
                                _m(_secret("EXAMPLE-KEY-NEW-0002")))
        self.assertNotIn("EXAMPLE-KEY-NEW-0002", diff.format_diff_report(d))


if __name__ == "__main__":
    unittest.main()
