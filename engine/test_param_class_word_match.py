"""classes_for_param must not match short keywords inside unrelated words.

The parameter classifier matched every keyword as a plain substring of the
name. Short keywords are also fragments of ordinary words, so "redirect" and
"redirect_uri" picked up LFI ("dir"), "profile" was tested for LFI first
("file"), "location" and "notification" went to IDOR ("cat"), "stage" to IDOR
("tag"), and "processor" to auth-bypass ("sso"). The result is capped at three
classes, so a wrong class also pushes out a right one.
"""
import unittest

import recon


class ParamClassWordMatch(unittest.TestCase):
    def check(self, name, expected):
        self.assertEqual(recon.classes_for_param(name), expected, name)

    def test_redirect_params_not_lfi(self):
        for name in ("redirect", "redirect_uri", "redirectUrl"):
            self.check(name, ["open-redirect", "ssrf"])

    def test_profile_not_lfi(self):
        self.check("profile", ["idor", "sqli"])

    def test_mid_word_fragments_fall_back_to_generic(self):
        for name in ("location", "notification", "certificate", "stage",
                     "processor", "footprint"):
            self.check(name, ["sqli", "xss", "idor"])

    def test_keyword_at_word_start_still_matches(self):
        self.check("filename", ["lfi"])
        self.check("file_path", ["lfi"])
        self.check("dirPath", ["lfi"])
        self.check("categoryId", ["idor", "sqli"])
        self.check("tags", ["idor", "sqli"])
        self.check("user_id", ["idor", "sqli"])
        self.check("sso_token", ["auth-bypass"])
        self.check("SAMLResponse", ["auth-bypass"])
        self.check("otp_code", ["mfa", "brute-force", "captcha-bypass"])
        self.check("goto", ["open-redirect", "ssrf"])

    def test_long_keywords_still_match_anywhere(self):
        self.check("accesstoken", ["auth-bypass"])
        self.check("jsessionid", ["idor", "sqli", "auth-bypass"])
        self.check("imageurl", ["ssrf"])
        self.check("returnurl", ["open-redirect", "ssrf"])

    def test_param_words(self):
        self.assertEqual(recon._param_words("categoryId"), ["category", "id"])
        self.assertEqual(recon._param_words("SAMLResponse"), ["saml", "response"])
        self.assertEqual(recon._param_words("g-recaptcha-response"), ["g", "recaptcha", "response"])
        self.assertEqual(recon._param_words(""), [])
        self.assertEqual(recon._param_words(None), [])


if __name__ == "__main__":
    unittest.main()
