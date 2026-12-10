"""openapi_recon must join operation paths onto the spec's base path.

Swagger 2.0 operation keys are relative to `basePath`, OpenAPI 3 keys to
`servers[0].url`. openapi_recon joined them straight onto the origin, so for
a spec with basePath "/api/v1" every surface item and every auth-sweep probe
went to "/users/..." instead of "/api/v1/users/...": a path the API does not
serve. Only a prefix on the spec's own origin may be used; another host or a
templated server URL keeps the old origin-root behaviour.
"""
import json
import unittest
import urllib.error
from unittest import mock

import recon
from scope import Scope

ORIGIN = "https://api.shop.test"


def _run(spec, seed=ORIGIN):
    scope = Scope(["api.shop.test"], seeds=[seed])
    sent = []

    def fake_probe(url, allow=None):
        if url.endswith("/openapi.json"):
            return 200, json.dumps(spec)
        return 0, ""

    class Opener:
        def open(self, req, timeout=10):
            sent.append(req.full_url)
            raise urllib.error.HTTPError(req.full_url, 401, "unauthorized", {}, None)

    with mock.patch.object(recon, "_probe", side_effect=fake_probe), \
            mock.patch.object(recon, "_OPENER", Opener()):
        items = recon.openapi_recon(scope, log=lambda *a: None)
    return sorted({it["url"] for it in items}), sent


class OpenapiBasePath(unittest.TestCase):
    def test_swagger2_base_path(self):
        spec = {"swagger": "2.0", "basePath": "/api/v1",
                "paths": {"/users/{id}": {"get": {}}}}
        urls, _ = _run(spec)
        self.assertEqual(urls, [ORIGIN + "/api/v1/users/{id}"])

    def test_openapi3_relative_server(self):
        spec = {"openapi": "3.0.0", "servers": [{"url": "/api/v3/"}],
                "security": [{"key": []}], "paths": {"/pets": {"get": {}}}}
        urls, sent = _run(spec)
        self.assertEqual(urls, [ORIGIN + "/api/v3/pets"])
        self.assertEqual(sent, [ORIGIN + "/api/v3/pets"])   # the auth sweep probes the same URL

    def test_openapi3_absolute_server_same_origin(self):
        spec = {"openapi": "3.0.0", "servers": [{"url": ORIGIN + "/v2"}],
                "paths": {"/orders": {"get": {}}}}
        urls, _ = _run(spec)
        self.assertEqual(urls, [ORIGIN + "/v2/orders"])

    def test_server_on_another_host_is_ignored(self):
        spec = {"openapi": "3.0.0", "servers": [{"url": "https://gateway.other.test/v9"}],
                "paths": {"/orders": {"get": {}}}}
        urls, _ = _run(spec)
        self.assertEqual(urls, [ORIGIN + "/orders"])

    def test_templated_or_odd_prefix_is_ignored(self):
        for servers in ([{"url": "{scheme}://api.shop.test/{base}"}], [{"url": "/{basePath}"}],
                        [{"url": "//gateway.other.test/v1"}], [{"url": "v1"}], None, [], [None]):
            spec = {"openapi": "3.0.0", "servers": servers, "paths": {"/orders": {"get": {}}}}
            urls, _ = _run(spec)
            self.assertEqual(urls, [ORIGIN + "/orders"], servers)

    def test_root_base_path_unchanged(self):
        spec = {"swagger": "2.0", "basePath": "/", "paths": {"/health": {"get": {}}}}
        urls, _ = _run(spec)
        self.assertEqual(urls, [ORIGIN + "/health"])

    def test_base_path_keeps_seed_port(self):
        scope_seed = "https://api.shop.test:8443"
        spec = {"swagger": "2.0", "basePath": "/api", "paths": {"/me": {"get": {}}}}
        urls, _ = _run(spec, seed=scope_seed)
        self.assertEqual(urls, [scope_seed + "/api/me"])


if __name__ == "__main__":
    unittest.main()
