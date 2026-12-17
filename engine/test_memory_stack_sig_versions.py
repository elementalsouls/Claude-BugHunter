"""The ledger's dead-class check must not depend on exact tech versions.

memory._stack_sig joined the raw tech fingerprints, versions included
("next.js:13.4.12|nginx:1.18.0"). Two engagements on the same stack one patch
release apart got different signatures, so negatives never added up across
them and a class that kept failing on that stack was never skipped. The
signature is now version-free, and rows already in negatives.jsonl are read
back in the same form so existing history still counts.
"""
import json
import os
import tempfile
import unittest
from unittest import mock

import memory


class StackSigVersions(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.dir = d.name
        env = mock.patch.dict(os.environ, {"BUGHUNTER_MEMORY_DIR": d.name})
        env.start()
        self.addCleanup(env.stop)

    def item(self, host):
        return {"url": f"https://{host}/search?q=1", "param": "q", "vuln_class": "csrf"}

    def test_signature_drops_versions(self):
        self.assertEqual(memory._stack_sig(["Nginx:1.18.0", "Next.js:13.4.12"]), "next.js|nginx")
        self.assertEqual(memory._stack_sig(["nginx/1.20.1", "Apache/2.4.41 (Ubuntu)", "PHP 8.1"]),
                         "apache|nginx|php")
        self.assertEqual(memory._stack_sig(["Django", "", None]), "django")
        self.assertEqual(memory._stack_sig(None), "")

    def test_dead_class_across_patch_releases(self):
        versions = ["1.18.0", "1.20.1", "1.22.0", "1.24.0", "1.25.3"]
        for i, v in enumerate(versions):
            host = f"shop{i}.test"
            memory.record_run(f"eng-{i}", [f"Nginx:{v}", f"Next.js:13.4.{i}"],
                              [f"https://{host}/search?q=1|q|csrf"], [])
        d = memory.skip_decision("shop9.test", ["Nginx:1.26.0", "Next.js:14.0.3"], self.item("shop9.test"))
        self.assertTrue(d["skip"], d)
        self.assertIn("dead-class", d["reason"])

    def test_versioned_confirmation_still_revives_class(self):
        for i in range(memory.DEAD_CLASS_THRESHOLD):
            memory.record_run(f"eng-{i}", [f"Nginx:1.{i}.0"], [f"https://h{i}.test/x|q|csrf"], [])
        memory.record_finding("eng-x", "other.test", ["Nginx:1.99.0"],
                              {"url": "https://other.test/x", "param": "q", "vuln_class": "csrf"},
                              {"reason": "token not checked"})
        d = memory.skip_decision("new.test", ["Nginx:2.0.0"], self.item("new.test"))
        self.assertFalse(d["skip"], d)

    def test_rows_written_with_versions_still_count(self):
        path = os.path.join(self.dir, "negatives.jsonl")
        with open(path, "w", encoding="utf-8") as f:
            for i in range(memory.DEAD_CLASS_THRESHOLD):
                f.write(json.dumps({"schema_version": 1, "ts": "2026-01-01T00:00:00Z",
                                    "host": f"h{i}.test", "stack_sig": f"next.js:13.4.{i}|nginx:1.18.0",
                                    "vuln_class": "csrf", "engagement": f"old-{i}"}) + "\n")
        d = memory.skip_decision("new.test", ["Next.js:14.0.0", "Nginx:1.26.0"], self.item("new.test"))
        self.assertTrue(d["skip"], d)

    def test_different_stack_is_not_dead(self):
        for i in range(memory.DEAD_CLASS_THRESHOLD):
            memory.record_run(f"eng-{i}", [f"Nginx:1.{i}.0"], [f"https://h{i}.test/x|q|csrf"], [])
        d = memory.skip_decision("new.test", ["Apache:2.4.58"], self.item("new.test"))
        self.assertFalse(d["skip"], d)


if __name__ == "__main__":
    unittest.main()
