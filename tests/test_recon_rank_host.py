"""cbh recon ranks a host from the labels it adds in front of the target.

_rank_host used substring checks over the whole hostname ("vpn." in h,
"test." in h, "auth." in h ...). A hint inside the target's own name matched
every host of that program, so for acmevpn.test, latest.test or oauth.test every
subdomain, cdn.* and static.* included, was ranked P1 "high-value surface" and
nothing reached the kill list. Inside a subdomain label the same substring
check misread latest.* and contest.* as test hosts.
"""
import unittest

from cbh import cli


class RankHostTests(unittest.TestCase):
    def rank(self, host, target):
        return cli._rank_host(host, target)[0]

    def test_hint_in_target_name_does_not_rank_every_host(self):
        for target in ("acmevpn.test", "shieldvpn.test", "latest.test", "oauth.test",
                       "lasso.test", "contest.test"):
            with self.subTest(target=target):
                self.assertEqual(self.rank(f"www.{target}", target), "P2")
                self.assertEqual(self.rank(f"shop.{target}", target), "P2")
                self.assertEqual(self.rank(f"cdn.{target}", target), "KILL")
                self.assertEqual(self.rank(f"static.{target}", target), "KILL")
                self.assertEqual(self.rank(f"api.{target}", target), "P1")

    def test_hint_must_be_a_whole_label_or_dash_part(self):
        target = "example.com"
        for host in ("latest.example.com", "contest.example.com", "oauth.example.com",
                     "lasso.example.com", "acmevpn.example.com", "squad.example.com"):
            with self.subTest(host=host):
                self.assertEqual(self.rank(host, target), "P2")

    def test_middle_dash_token_hint_ranks_p1(self):
        # a hint joined in the MIDDLE of a dashed label (eu-api-prod) used to miss.
        target = "example.com"
        for host in ("eu-api-prod.example.com", "my-auth-service.example.com",
                     "acme-staging-eu.example.com"):
            with self.subTest(host=host):
                self.assertEqual(self.rank(host, target), "P1")

    def test_real_hints_still_rank_p1(self):
        target = "example.com"
        for host in ("api.example.com", "api-v2.example.com", "v2.api.example.com",
                     "partner-api.example.com", "dev-portal.example.com",
                     "staging.app.example.com", "auth.example.com", "sso.example.com",
                     "vpn.example.com", "qa.example.com", "gw.example.com",
                     "graphql.example.com", "mygraphql.example.com",
                     "cdn.api.example.com"):
            with self.subTest(host=host):
                self.assertEqual(self.rank(host, target), "P1")

    def test_kill_list_uses_the_leftmost_label(self):
        self.assertEqual(self.rank("images.example.com", "example.com"), "KILL")
        self.assertEqual(self.rank("app.images.example.com", "example.com"), "P2")

    def test_multi_label_suffix_target(self):
        target = "example.co.uk"
        self.assertEqual(self.rank("www.example.co.uk", target), "P2")
        self.assertEqual(self.rank("api.example.co.uk", target), "P1")
        self.assertEqual(self.rank("example.co.uk", target), "P2")

    def test_target_itself_and_no_target(self):
        self.assertEqual(self.rank("api.example.com", "api.example.com"), "P1")
        self.assertEqual(self.rank("latest.test", "latest.test"), "P2")
        self.assertEqual(self.rank("cdn.acmevpn.test", None), "KILL")
        self.assertEqual(self.rank("api.example.com", None), "P1")
        self.assertEqual(self.rank("Cdn.AcmeVPN.test.", "acmevpn.test"), "KILL")

    def test_build_manifest_ranks_against_its_target(self):
        target = "acmevpn.test"
        live = [{"host": h, "url": f"https://{h}/", "code": 200}
                for h in ("cdn.acmevpn.test", "www.acmevpn.test", "api.acmevpn.test")]
        resolved = {r["host"]: ["192.0.2.1"] for r in live}
        manifest = cli.build_manifest(target, set(resolved), resolved, live)
        ranks = {r["host"]: r["priority"] for r in manifest["ranked_surface"]}
        self.assertEqual(ranks, {"api.acmevpn.test": "P1", "www.acmevpn.test": "P2",
                                 "cdn.acmevpn.test": "KILL"})
        self.assertEqual([r["host"] for r in manifest["ranked_surface"]],
                         ["api.acmevpn.test", "www.acmevpn.test", "cdn.acmevpn.test"])


if __name__ == "__main__":
    unittest.main()
