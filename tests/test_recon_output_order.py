import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from cbh import cli


class ReconOutputOrderTests(unittest.TestCase):
    def test_live_hosts_are_sorted_after_concurrent_probes(self):
        hosts = {"example.test", "a.example.test", "b.example.test"}
        completion_order = ["b.example.test", "example.test", "a.example.test"]

        def finish_in_order(futures):
            by_host = {host: future for future, host in futures.items()}
            return [by_host[host] for host in completion_order]

        def probe(host):
            return {
                "url": f"https://{host}/",
                "code": 200,
                "server": "synthetic",
                "title": "fixture",
                "powered_by": "",
                "drupal_cache": "",
            }

        with tempfile.TemporaryDirectory() as tmp:
            args = SimpleNamespace(target="example.test", out=tmp, proxy=None, burp=False)
            with patch.object(cli, "recon_subdomains_via_crtsh", return_value=hosts - {"example.test"}), \
                 patch.object(cli, "recon_subdomains_via_subfinder", return_value=set()), \
                 patch.object(cli, "recon_resolve", return_value=["192.0.2.1"]), \
                 patch.object(cli, "recon_http_probe", side_effect=probe), \
                 patch.object(cli, "configure_proxy_from_args"), \
                 patch("concurrent.futures.as_completed", side_effect=finish_in_order), \
                 contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(cli.cmd_recon(args), 0)

            output = Path(tmp) / "example.test" / "live-hosts.json"
            rows = json.loads(output.read_text(encoding="utf-8"))

        self.assertEqual([row["host"] for row in rows], sorted(hosts))


if __name__ == "__main__":
    unittest.main()
