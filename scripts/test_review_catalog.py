"""Regression checks for importing named grades and resuming an audited catalog."""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("review_catalog", Path(__file__).with_name("review-catalog.py"))
reader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reader)


class CatalogReviewTest(unittest.TestCase):
    def setUp(self):
        self.film = {"id": "demo", "line": "The till is empty. We sold out."}
        self.tax = {"assertion": {"definition": "State the premise directly."}}
        self.original = {
            "cue": "We sold out.", "techniqueIds": ["assertion"],
            "move": "The empty till sets up a surprising sale.",
            "caveat": "The words leave the missing cash unexplained.",
            "recommendedExample": True,
            "scores": [4, 2, 3, 5, 4, 3],
            "reasons": ["The shop sold out.", "The cash is missing.", "A till locates the sale.",
                        "Why is the till empty?", "Two terse statements set up the contrast.",
                        "The final sale is disclosed."],
        }

    def test_named_dimensions_survive_shuffled_model_output(self):
        fields = dict(self.original)
        grades = {axis: {"score": fields["scores"][i], "evidence": fields["reasons"][i]}
                  for i, axis in enumerate(reader.AXES)}
        del fields["scores"], fields["reasons"]
        fields["grades"] = dict(reversed(grades.items()))
        result = reader.validate(fields, self.film, self.tax, "test-reader")
        self.assertEqual(result["scores"], self.original["scores"])
        self.assertEqual(result["reasons"], self.original["reasons"])

    def test_source_cue_and_text_only_claims(self):
        for change in [{"cue":"We went viral."}, {"scores":None}, {"techniqueIds":[[]]},
                       {"reasons":["The speaker is clearly heard.", *self.original["reasons"][1:]]}]:
            with self.subTest(change=change):
                self.assertIsNone(reader.validate({**self.original, **change}, self.film, self.tax, "test-reader"))

    def test_audited_rows_can_be_reused_offline_and_source_changes_require_review(self):
        with tempfile.TemporaryDirectory() as directory:
            data = Path(directory)
            row = reader.validate(self.original, self.film, self.tax, "test-reader")
            row["auditNote"] = "Checked against the archived line."
            save = lambda name, value: (data/name).write_text(json.dumps(value), encoding="utf-8")
            save("techniques.json", self.tax)
            save("catalog.json", [self.film])
            save("catalog-reviews.json", [row])
            with patch.object(reader, "DATA", data), patch.dict(reader.os.environ, {}, clear=True), \
                 patch("sys.argv", ["review-catalog.py","--cache",str(data/"cache")]), contextlib.redirect_stdout(io.StringIO()):
                reader.main()
                self.assertEqual(reader.load(data/"catalog-reviews.json"), [row])
                save("catalog.json", [{**self.film,"line":"A new opening."}])
                with self.assertRaisesRegex(SystemExit,"GROQ_API_KEY"):
                    reader.main()
                self.assertEqual(reader.load(data/"catalog-reviews.json"), [row])
