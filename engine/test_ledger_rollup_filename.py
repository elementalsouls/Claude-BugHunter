import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import memory


class LedgerRollupFilenameTests(unittest.TestCase):
    def setUp(self):
        self._dir = tempfile.TemporaryDirectory()
        self.folder = self._dir.name
        self._env = patch.dict(os.environ, {"BUGHUNTER_MEMORY_DIR": self.folder})
        self._env.start()

    def tearDown(self):
        self._env.stop()
        self._dir.cleanup()

    def _targets(self):
        return sorted(p.name for p in Path(self.folder, "targets").iterdir())

    def test_ipv6_target_rollup_is_written_and_read_back(self):
        # '::1.json' is not a valid Windows file name: record_run used to crash here.
        memory.record_run("eng", ["nginx"], ["http://[::1]:8080/a|q|xss"], [])
        self.assertEqual(self._targets(), ["%3A%3A1.json"])
        for spelling in ("::1", "[::1]", "::1."):
            doc = memory.rollup(spelling)
            self.assertIsNotNone(doc, spelling)
            self.assertEqual(doc["host"], "::1")
            self.assertEqual(doc["sessions"], 1)

    def test_plain_hostname_keeps_its_existing_file_name(self):
        memory.record_run("eng", [], ["https://a.com/x|id|idor"], [])
        self.assertEqual(self._targets(), ["a.com.json"])
        self.assertEqual(memory.rollup("A.com")["host"], "a.com")

    def test_rollup_lookup_cannot_leave_the_targets_folder(self):
        outside = Path(self.folder, "secret.json")
        outside.write_text('{"leaked": true}', encoding="utf-8")
        Path(self.folder, "targets").mkdir(exist_ok=True)
        for host in ("../secret", "..\\secret", "x/../../secret"):
            self.assertIsNone(memory.rollup(host), host)
            path = memory._rollup_path(self.folder, host)
            self.assertEqual(Path(path).parent, Path(self.folder, "targets"), host)

    def test_empty_host_names_no_file(self):
        self.assertIsNone(memory._rollup_path(self.folder, ""))
        self.assertIsNone(memory._rollup_path(self.folder, "."))
        self.assertIsNone(memory.rollup(""))


if __name__ == "__main__":
    unittest.main()
