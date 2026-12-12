"""The engagement report must keep a PoC intact when it holds backticks or lines.

report() wrapped the URL, the winning request and the captured exchange in single
backticks. A command-injection or XSS PoC (`;`id``, alert`1`) closed the span
early, and a raw HTTP request's blank line ended the list item, so the client
deliverable showed a mangled request with the rest rendered as Markdown.
"""
import os
import tempfile
import unittest
from types import SimpleNamespace

import engine
import state


def _render(**finding):
    base = tempfile.TemporaryDirectory()
    e = engine.Engine.__new__(engine.Engine)
    e.eng = state.Engagement(base.name, "t")
    e.scope = SimpleNamespace(name="t", in_scope=["shop.test"])
    e.mock = True
    e.use_memory = e.use_metrics = False
    f = {"url": "https://shop.test/ping", "vuln_class": "rce", "severity": "high",
         "evidence": "uid=33(www-data)", "verdict": {"reason": "ok"}, **finding}
    e.eng.state["confirmed"] = [f]
    try:
        with open(e.report(), encoding="utf-8") as fh:
            return fh.read()
    finally:
        base.cleanup()


class CodeSpanTests(unittest.TestCase):
    def test_backticks_in_request_get_a_longer_fence(self):
        req = "curl 'https://shop.test/ping?host=127.0.0.1;`id`'"
        self.assertIn("- **Request:** ``" + req + "``\n", _render(request=req))

    def test_request_starting_with_a_backtick_is_padded(self):
        self.assertEqual(engine._md_code("`id`"), "`` `id` ``")
        self.assertEqual(engine._md_code("a``b"), "```a``b```")

    def test_plain_values_render_as_before(self):
        report = _render(request="GET /ping?host=127.0.0.1", param="host")
        self.assertIn("- **URL:** `https://shop.test/ping` (param `host`)\n", report)
        self.assertIn("- **Request:** `GET /ping?host=127.0.0.1`\n", report)
        self.assertIn("- **Request:** ``\n", _render(request=""))

    def test_multiline_request_is_a_fenced_block_in_the_list_item(self):
        req = "POST /api/ping HTTP/1.1\r\nHost: shop.test\r\n\r\n{\"host\":\"`id`\"}"
        report = _render(request=req)
        self.assertIn("- **Request:**\n  ```\n  POST /api/ping HTTP/1.1\n  Host: shop.test\n\n"
                      "  {\"host\":\"`id`\"}\n  ```\n- **Verifier:** ok", report)

    def test_fence_outgrows_a_triple_backtick_inside_the_request(self):
        block = engine._md_request("line one\n```\nline three")
        self.assertTrue(block.startswith("\n  ````\n"), block)
        self.assertTrue(block.endswith("\n  ````"), block)

    def test_captured_exchange_and_scope_warning_use_safe_spans(self):
        report = _render(request="GET /r", scope_warning=["evil`.test"],
                         exchange={"replayed": True, "request_line": "GET /r?n=`x`",
                                   "status": 302, "location": "https://evil.test/`a`"})
        self.assertIn("- **Captured exchange:** `` GET /r?n=`x` `` → HTTP 302, "
                      "Location: `` https://evil.test/`a` ``\n", report)
        self.assertIn("``evil`.test``", report)


if __name__ == "__main__":
    unittest.main()
