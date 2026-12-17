"""in_scope() must drop the vendor+product entries in OUT_OF_SCOPE_VENDOR_PREFIXES.

The prefixes "Adobe Acrobat", "Adobe Reader" and "Microsoft Edge" were tested
against vendorProject alone, but the KEV feed splits those into vendor "Adobe" /
"Microsoft" and product "Acrobat and Reader" / "Edge ...". They could never
match, and Adobe and Microsoft are in IN_SCOPE_VENDORS, so desktop Acrobat and
browser CVEs were listed as coverage gaps in docs/cve-coverage.md.
"""
import importlib.util
import os
import unittest

_REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_SCRIPT = os.path.join(_REPO, "scripts", "refresh-cve-index.py")
_spec = importlib.util.spec_from_file_location("refresh_cve_index", _SCRIPT)
refresh = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(refresh)


def _v(vendor, product, name=""):
    return {"vendorProject": vendor, "product": product, "vulnerabilityName": name}


class OutOfScopeProductTests(unittest.TestCase):
    def test_acrobat_and_reader_are_out_of_scope(self):
        self.assertFalse(refresh.in_scope(_v("Adobe", "Acrobat")))
        self.assertFalse(refresh.in_scope(_v("Adobe", "Acrobat and Reader")))
        self.assertFalse(refresh.in_scope(_v("Adobe", "Reader")))

    def test_edge_is_out_of_scope(self):
        self.assertFalse(refresh.in_scope(_v("Microsoft", "Edge (Chromium-based)")))
        self.assertFalse(refresh.in_scope(_v("Microsoft", "Edge")))

    def test_vendor_prefix_still_excludes(self):
        self.assertFalse(refresh.in_scope(_v("Google", "Chromium V8")))
        self.assertFalse(refresh.in_scope(_v("Apple", "iOS")))

    def test_other_products_of_those_vendors_stay_in_scope(self):
        self.assertTrue(refresh.in_scope(_v("Adobe", "ColdFusion")))
        self.assertTrue(refresh.in_scope(_v("Microsoft", "Exchange Server")))
        self.assertTrue(refresh.in_scope(_v("Microsoft", "SharePoint")))
        self.assertTrue(refresh.in_scope(_v("Microsoft", "Windows")))


if __name__ == "__main__":
    unittest.main()
