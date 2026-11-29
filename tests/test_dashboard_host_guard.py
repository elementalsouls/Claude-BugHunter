"""The offensive-osint dashboard scans an operator-named path and returns the
secret values it finds, over unauthenticated POST endpoints. It binds to
127.0.0.1, but never validated the request Host header, so a DNS-rebinding page
(rebound to 127.0.0.1) was same-origin and could read ~/.aws/credentials, .env,
etc. The handler must reject any request whose Host is not the bound loopback
address. Reported in GHSA-4wf7-g5hc-fwv5 (@giri-kondisetty) and
GHSA-vf2h-gj32-wqpj (@Johnnnny0823)."""
import http.client
import importlib.util
import os
import threading
import unittest
from http.server import ThreadingHTTPServer

_DASH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "skills", "offensive-osint", "scripts", "dashboard.py",
)
_spec = importlib.util.spec_from_file_location("osint_dashboard", _DASH)
dashboard = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(dashboard)


class HostAllowedTests(unittest.TestCase):
    SRV = ("127.0.0.1", 8765)

    def test_loopback_hosts_allowed(self):
        for h in ("127.0.0.1:8765", "localhost:8765", "LOCALHOST:8765"):
            self.assertTrue(dashboard._host_allowed(h, self.SRV), h)

    def test_foreign_host_rejected(self):
        for h in ("evil.attacker.com", "evil.attacker.com:8765", "other-site.example:8765"):
            self.assertFalse(dashboard._host_allowed(h, self.SRV), h)

    def test_missing_host_rejected(self):
        self.assertFalse(dashboard._host_allowed(None, self.SRV))
        self.assertFalse(dashboard._host_allowed("", self.SRV))

    def test_wrong_port_rejected(self):
        self.assertFalse(dashboard._host_allowed("127.0.0.1:9999", self.SRV))


class HostGuardIntegrationTests(unittest.TestCase):
    """A live request with a spoofed Host must get 403, not a scan result."""

    def setUp(self):
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), dashboard.Handler)
        self.port = self.httpd.server_address[1]
        self.t = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.t.start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()

    def _post(self, host_header):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request("POST", "/api/scan", body='{"path":"/etc/hostname"}',
                  headers={"Host": host_header, "Content-Type": "application/json"})
        r = c.getresponse()
        status = r.status
        r.read()
        c.close()
        return status

    def test_spoofed_host_is_forbidden(self):
        self.assertEqual(self._post("evil.attacker.com"), 403)

    def test_correct_host_is_not_forbidden(self):
        self.assertNotEqual(self._post(f"127.0.0.1:{self.port}"), 403)


if __name__ == "__main__":
    unittest.main()
