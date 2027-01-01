"""The CVSS v3.1 example scores in the triage and report docs match their vectors.

Four rows in `skills/triage-validation/SKILL.md` and two in `commands/report.md`
carried a score that is not the CVSS v3.1 base score of the vector beside it
(e.g. the scope-changed SSRF vector is 10.0, not 9.1).  The tests below
recompute every listed example from its vector with the FIRST v3.1 formula.
"""
import math
import os
import re
import unittest

_REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

_AV = {"N": 0.85, "A": 0.62, "L": 0.55, "P": 0.2}
_AC = {"L": 0.77, "H": 0.44}
_UI = {"N": 0.85, "R": 0.62}
_CIA = {"H": 0.56, "L": 0.22, "N": 0.0}

VECTOR = re.compile(
    r"AV:[NALP]/AC:[LH]/PR:[NLH]/UI:[NR]/S:[UC]/C:[HLN]/I:[HLN]/A:[HLN]"
)


def _roundup1(value):
    """CVSS v3.1 Roundup: round up to one decimal, exact tenths kept."""
    scaled = int(round(value * 100000))
    if scaled % 10000 == 0:
        return scaled / 100000.0
    return (math.floor(scaled / 10000) + 1) * 10000 / 100000.0


def cvss31_base_score(vector):
    """The CVSS v3.1 base score of `vector` (FIRST specification)."""
    m = dict(part.split(":", 1) for part in vector.split("/"))
    changed = m["S"] == "C"
    pr = {
        "N": 0.85,
        "L": 0.68 if changed else 0.62,
        "H": 0.50 if changed else 0.27,
    }[m["PR"]]
    iss = 1 - (1 - _CIA[m["C"]]) * (1 - _CIA[m["I"]]) * (1 - _CIA[m["A"]])
    if changed:
        impact = 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02) ** 15
    else:
        impact = 6.42 * iss
    exploitability = 8.22 * _AV[m["AV"]] * _AC[m["AC"]] * pr * _UI[m["UI"]]
    if impact <= 0:
        return 0.0
    if changed:
        return _roundup1(min(1.08 * (impact + exploitability), 10))
    return _roundup1(min(impact + exploitability, 10))


def severity(score):
    if score == 0:
        return "None"
    if score < 4:
        return "Low"
    if score < 7:
        return "Medium"
    if score < 9:
        return "High"
    return "Critical"


def _read(*parts):
    with open(os.path.join(_REPO, *parts), encoding="utf-8") as fh:
        return fh.read()


class Cvss31FormulaTests(unittest.TestCase):
    def test_known_scores(self):
        self.assertEqual(cvss31_base_score("AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N"), 6.5)
        self.assertEqual(cvss31_base_score("AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"), 9.8)
        # Scope changed: impact uses the changed formula and an SSRF can reach 10.0.
        self.assertEqual(cvss31_base_score("AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:N"), 10.0)
        self.assertEqual(cvss31_base_score("AV:N/AC:L/PR:L/UI:N/S:C/C:H/I:L/A:N"), 8.5)


class TriageValidationTableTests(unittest.TestCase):
    """| Finding | Score | Severity | Vector |"""

    def test_every_row_scores_its_vector(self):
        rows = re.findall(
            r"^\|(.+?)\|\s*([\d.]+)\s*\|\s*(\w+)\s*\|\s*(" + VECTOR.pattern + r")\s*\|",
            _read("skills", "triage-validation", "SKILL.md"),
            re.MULTILINE,
        )
        self.assertGreaterEqual(len(rows), 9, "no example rows parsed")
        for finding, score, sev, vector in rows:
            with self.subTest(finding=finding.strip()):
                self.assertAlmostEqual(float(score), cvss31_base_score(vector))
                self.assertEqual(sev, severity(cvss31_base_score(vector)))


class ReportCommandExamplesTests(unittest.TestCase):
    """-> VECTOR = 9.8 Critical"""

    def test_every_example_line_scores_its_vector(self):
        lines = re.findall(
            r"^\s*\u2192\s*(" + VECTOR.pattern + r")\s*=\s*([\d.]+)\s+(\w+)",
            _read("commands", "report.md"),
            re.MULTILINE,
        )
        self.assertGreaterEqual(len(lines), 4, "no example lines parsed")
        for vector, score, sev in lines:
            with self.subTest(vector=vector):
                self.assertAlmostEqual(float(score), cvss31_base_score(vector))
                self.assertEqual(sev, severity(cvss31_base_score(vector)))


if __name__ == "__main__":
    unittest.main()
