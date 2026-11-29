import unittest

from enrich_hooks import enrich_entry
from audit_openings import audit, suspicious_phrase


def row(line, **fields):
    return {"line": line, "openingStatus": "source-transcript", "language": "en", **fields}


class EnrichmentTests(unittest.TestCase):
    def test_missing_visual_and_caption_abstentions(self):
        for entry in [row(None), row("They built a tool.", openingStatus="visual-first"),
                      row("[Music]"), row("Like, please subscribe, thanks."), row("Hello!")]:
            result = enrich_entry(entry)
            self.assertEqual(result["gradingMethod"], "unscored")
            self.assertIsNone(result["scores"])
            self.assertEqual(result["reasons"], [])

    def test_non_english_words_are_not_penalized(self):
        result = enrich_entry(row("Vamos a ver cómo funciona nuestro nuevo producto.", language="es"))
        self.assertIsNone(result["scores"])
        self.assertEqual(result["scoringLanguage"], "es")

    def test_duplicate_source_and_long_sparse_cues_are_held_for_audio_review(self):
        first = {"id":"a","company":"A","line":"Watch the light change from yellow to blue."}
        second = {**first,"id":"b","company":"B"}
        sparse = {"id":"c","company":"C","line":"Try the new sensor.","openingSegments":[{"start":0,"end":20,"text":"Try the new sensor."}]}
        report = audit([first, second, sparse])
        self.assertEqual(set(report["exclusions"]), {"a","b","c"})
        self.assertEqual(report["sparseFirstCues"], ["c"])
        self.assertIn("c", audit([first, second, sparse], confirmed_ids={"a"})["exclusions"])
        self.assertNotIn("a", audit([first, second, sparse], confirmed_ids={"a"})["exclusions"])
        self.assertFalse(suspicious_phrase("My name is Grant. I run a YouTube channel about visualizing math."))
        self.assertTrue(suspicious_phrase("Well, unfortunately, that is the end of the launch video."))

    def test_question_quantity_and_role_are_graded_independently(self):
        line = "Why do nurses spend three hours retyping the same discharge note?"
        result = enrich_entry(row(line))
        self.assertEqual(result["gradingMethod"], "local-rubric")
        self.assertEqual(result["pattern"], "Question")
        self.assertEqual(len(result["scores"]), 6)
        self.assertEqual(len(result["reasons"]), 6)
        self.assertGreaterEqual(result["scores"][2], 4)
        self.assertGreaterEqual(result["scores"][3], 4)
        self.assertTrue(all("“" in reason and "”" in reason for reason in result["reasons"]))
        self.assertEqual(enrich_entry(row(line, views=10_000_000))["scores"], result["scores"])
        self.assertEqual(enrich_entry(result)["scores"], result["scores"])

    def test_greeting_is_not_a_concrete_product_claim(self):
        result = enrich_entry(row("Bonjour! He Xiaopeng here. It is a pleasure to see you all again."))
        self.assertEqual(result["pattern"], "Introduction")
        self.assertEqual(result["scores"], [3, 1, 2, 1, 3, 1])
        self.assertIn("speaker", result["reasons"][0])

    def test_existing_editorial_ratings_survive_import(self):
        original = {"line": "Watch this.", "scores": [4, 3, 2, 5, 4, 3], "reasons": ["edited"] * 6}
        saved = enrich_entry(original)
        self.assertEqual(saved["gradingMethod"], "editorial")
        self.assertEqual(saved["scores"], original["scores"])
        self.assertEqual(saved["reasons"], original["reasons"])
