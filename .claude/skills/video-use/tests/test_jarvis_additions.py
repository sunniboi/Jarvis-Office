import sys
import unittest
from pathlib import Path
from types import SimpleNamespace as NS

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "helpers"))
from pack_transcripts import group_into_phrases
from render import zoom_filter
from whisper_local import to_scribe


class WhisperShape(unittest.TestCase):
    def test_words_match_scribe_shape_and_split_on_silence(self):
        seg = NS(words=[NS(word=" Hallo,", start=0.0, end=0.4), NS(word=" Welt", start=0.35, end=0.8),
                        NS(word=" weiter", start=2.0, end=2.4)])
        out = to_scribe([seg], "de", "small")
        self.assertEqual([w["type"] for w in out["words"]], ["word", "spacing", "word", "spacing", "word"])
        self.assertEqual(out["text"], "Hallo, Welt weiter")
        self.assertEqual(out["words"][2]["start"], 0.4)  # overlap is clamped
        self.assertEqual(len(group_into_phrases(out["words"])), 2)


class Zoom(unittest.TestCase):
    def test_no_zoom_is_a_noop(self):
        self.assertEqual(zoom_filter(None, 2, "30"), "")

    def test_rejects_zooming_out_past_the_frame(self):
        with self.assertRaises(ValueError):
            zoom_filter({"from": 0.9, "to": 1.1}, 2, "30")

    def test_accepts_fractional_rate(self):
        self.assertIn("fps=30000/1001", zoom_filter({"to": 1.2}, 2, "30000/1001"))


if __name__ == "__main__":
    unittest.main()
