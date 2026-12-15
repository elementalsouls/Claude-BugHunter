"""classes_for_openapi must not read "sso" or "/auth" inside unrelated path words.

"sso" is a substring of /lessons, /accessories and /processors, and "/auth" is
the start of /authors. Each such operation got a false saml or auth-bypass class,
and because only three classes are kept, the false one could push out a real one
(sqli on an operation that takes parameters).
"""
import unittest

import recon

QUERY = {"parameters": [{"in": "query", "name": "q"}]}


def _classes(path, op=QUERY, method="get"):
    return recon.classes_for_openapi(path, method, op, True)


class OpenApiClassWordTests(unittest.TestCase):
    def test_sso_inside_a_word_is_not_saml(self):
        for path in ("/api/lessons", "/api/processors/{id}", "/api/accessories"):
            self.assertNotIn("saml", _classes(path), path)

    def test_false_saml_no_longer_evicts_sqli(self):
        self.assertEqual(_classes("/api/users/{id}/accessories"), ["idor", "auth-bypass", "sqli"])

    def test_authors_is_not_auth(self):
        self.assertEqual(_classes("/api/authors"), ["sqli"])

    def test_real_sso_and_saml_paths_still_match(self):
        for path in ("/api/sso/login", "/sso", "/api/ssoCallback", "/saml2/acs", "/api/SAMLResponse"):
            self.assertIn("saml", _classes(path), path)

    def test_real_auth_paths_still_match(self):
        for path in ("/api/auth/token", "/auth", "/api/authorize", "/api/authentication",
                     "/oauth/authorize", "/login"):
            self.assertIn("auth-bypass", _classes(path), path)


if __name__ == "__main__":
    unittest.main()
