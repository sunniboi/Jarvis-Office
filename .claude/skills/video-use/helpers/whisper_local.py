"""Local transcription with faster-whisper, returned in the Scribe JSON shape.

Not part of upstream video-use: added in Jarvis-Office so that transcription
works without an API key and no audio leaves the machine. The model is
downloaded once from Hugging Face on first use.

Differences to Scribe: no speaker diarization (every word is speaker_0), no
audio events, and some fillers can be missing from the transcript.
"""

from __future__ import annotations

import os
import threading
import wave
from pathlib import Path

import numpy as np

DEFAULT_MODEL = os.environ.get("VIDEO_USE_WHISPER_MODEL", "large-v3-turbo")

# Whisper tends to drop hesitations. A prompt that contains them nudges it to
# write them down. Only used where the prompt matches the spoken language.
FILLER_PROMPTS = {
    "de": "Ähm, also, äh, ja, hm, ich, ich wollte sagen, öh, genau.",
    "en": "Um, so, uh, yeah, hmm, I, I was going to say, er, right.",
}

_models: dict[str, object] = {}
_lock = threading.Lock()


def _get_model(name: str):
    with _lock:
        if name not in _models:
            from faster_whisper import WhisperModel

            _models[name] = WhisperModel(name, device="auto", compute_type="default" if _has_cuda() else "int8")
        return _models[name]


def _has_cuda() -> bool:
    import ctranslate2

    return ctranslate2.get_cuda_device_count() > 0


def _read_wav(path: Path) -> np.ndarray:
    """Read the 16 kHz mono PCM wav that transcribe.py extracts.

    Done here rather than with faster-whisper's decoder, which breaks with
    some PyAV versions.
    """
    with wave.open(str(path), "rb") as w:
        if (w.getframerate(), w.getnchannels(), w.getsampwidth()) != (16000, 1, 2):
            raise ValueError(f"{path.name}: expected 16 kHz mono 16-bit PCM")
        return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768


def to_scribe(segments, language: str, model_name: str) -> dict:
    """Turn faster-whisper segments into Scribe's {language_code, text, words}."""
    words: list[dict] = []
    for seg in segments:
        for w in seg.words or []:
            text = w.word.strip()
            if not text:
                continue
            start, end = round(float(w.start), 3), round(float(w.end), 3)
            if words:
                prev_end = words[-1]["end"]
                start = max(start, prev_end)
                end = max(end, start)
                words.append({"text": " ", "start": prev_end, "end": start,
                              "type": "spacing", "speaker_id": "speaker_0"})
            words.append({"text": text, "start": start, "end": end,
                          "type": "word", "speaker_id": "speaker_0"})
    return {
        "engine": f"whisper:{model_name}",
        "language_code": language,
        "text": "".join(w["text"] for w in words),
        "words": words,
    }


def call_whisper(audio_path: Path, language: str | None = None, model_name: str | None = None) -> dict:
    name = model_name or DEFAULT_MODEL
    model = _get_model(name)
    audio = _read_wav(audio_path)
    if not language:
        language, _, _ = model.detect_language(audio, vad_filter=True)
    segments, _ = model.transcribe(
        audio,
        language=language,
        word_timestamps=True,
        vad_filter=True,
        condition_on_previous_text=False,
        initial_prompt=FILLER_PROMPTS.get(language),
    )
    return to_scribe(segments, language, name)
