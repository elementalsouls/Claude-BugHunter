"""recon.classify() matched "/ai", "/go" and "/auth" as plain substrings, so
/airlines went to the LLM hunt, /goods/12 to open-redirect and /authors/12 to
auth-bypass. These short keywords must end at the path word.
"""
import unittest

import recon


def cls(url):
    return recon.classify({"url": url})


class ClassifyPathWordTests(unittest.TestCase):
    def test_words_that_only_start_with_the_keyword_are_not_matched(self):
        self.assertNotEqual(cls("https://shop.example.com/airlines"), "llm-ai")
        self.assertNotEqual(cls("https://shop.example.com/aid/5"), "llm-ai")
        self.assertNotEqual(cls("https://shop.example.com/goods/12"), "open-redirect")
        self.assertNotEqual(cls("https://shop.example.com/google-maps"), "open-redirect")
        self.assertNotEqual(cls("https://shop.example.com/authors/12"), "auth-bypass")
        self.assertNotEqual(cls("https://shop.example.com/author"), "auth-bypass")

    def test_the_keywords_themselves_still_match(self):
        self.assertEqual(cls("https://shop.example.com/ai"), "llm-ai")
        self.assertEqual(cls("https://shop.example.com/ai/complete"), "llm-ai")
        self.assertEqual(cls("https://shop.example.com/api/ai-assistant"), "llm-ai")
        self.assertEqual(cls("https://shop.example.com/go?to=x"), "open-redirect")
        self.assertEqual(cls("https://shop.example.com/auth"), "auth-bypass")
        self.assertEqual(cls("https://shop.example.com/authorize"), "auth-bypass")
        self.assertEqual(cls("https://shop.example.com/authentication/login"), "auth-bypass")

    def test_classify_all_does_not_add_llm_classes_for_airlines(self):
        self.assertNotIn("llm-ai", recon.classify_all({"url": "https://shop.example.com/airlines"}))
        self.assertIn("llm-ai", recon.classify_all({"url": "https://shop.example.com/api/ai/complete"}))


if __name__ == "__main__":
    unittest.main()
