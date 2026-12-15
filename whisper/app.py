"""
Minutely — self-hosted Whisper transcription service (report §2.3.5).

faster-whisper (CTranslate2) behind a small FastAPI app. Audio never leaves the host.

Endpoints
  GET  /health      -> model / device info
  POST /transcribe  -> multipart: file, language?, initial_prompt?, hotwords?
"""

from __future__ import annotations

import logging
import os
import tempfile
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from faster_whisper import WhisperModel

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("whisper")

MODEL_NAME = os.getenv("WHISPER_MODEL", "small")
DEVICE = os.getenv("WHISPER_DEVICE", "auto").lower()
COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "auto").lower()
MODEL_DIR = os.getenv("WHISPER_MODEL_DIR") or None
DEFAULT_LANGUAGE = os.getenv("WHISPER_LANGUAGE") or None
MAX_UPLOAD_BYTES = int(os.getenv("WHISPER_MAX_UPLOAD_MB", "500")) * 1024 * 1024

_state: dict = {}
_lock = threading.Lock()  # one inference at a time on a single GPU


def _candidates() -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    if DEVICE in ("auto", "cuda"):
        out.append(("cuda", "float16" if COMPUTE_TYPE == "auto" else COMPUTE_TYPE))
    if DEVICE in ("auto", "cpu"):
        out.append(("cpu", "int8" if COMPUTE_TYPE == "auto" else COMPUTE_TYPE))
    return out


def check_decoder() -> None:
    """Decode a tiny in-memory WAV through faster-whisper's real file path (PyAV), so a broken
    faster-whisper/PyAV pairing fails at start-up instead of on the first upload."""
    import io
    import wave

    from faster_whisper.audio import decode_audio

    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(b"\x00\x00" * 1600)
    buf.seek(0)
    try:
        decode_audio(buf)
    except TypeError as e:
        raise SystemExit(f"audio decoding is broken ({e}): faster-whisper/PyAV version mismatch, see requirements.txt") from e


def load_model() -> None:
    """Try GPU first, fall back to CPU. A warm-up pass surfaces missing CUDA libs/kernels at boot."""
    last_err: Exception | None = None
    for device, compute_type in _candidates():
        try:
            t0 = time.perf_counter()
            model = WhisperModel(MODEL_NAME, device=device, compute_type=compute_type, download_root=MODEL_DIR)
            segments, _ = model.transcribe(np.zeros(16000, dtype=np.float32), language="en")
            list(segments)
            check_decoder()
            _state.update(model=model, device=device, compute_type=compute_type)
            log.info("loaded whisper '%s' on %s/%s in %.1fs", MODEL_NAME, device, compute_type, time.perf_counter() - t0)
            return
        except Exception as e:  # noqa: BLE001 - we want to try the next device whatever failed
            log.warning("whisper load failed on %s/%s: %s", device, compute_type, e)
            last_err = e
    raise RuntimeError(f"could not load whisper model '{MODEL_NAME}': {last_err}")


@asynccontextmanager
async def lifespan(_: FastAPI):
    load_model()
    yield


app = FastAPI(title="Minutely Whisper", lifespan=lifespan)


@app.get("/health")
def health() -> dict:
    return {
        "status": "ok" if "model" in _state else "loading",
        "model": MODEL_NAME,
        "device": _state.get("device"),
        "compute_type": _state.get("compute_type"),
    }


@app.post("/transcribe")
def transcribe(
    file: UploadFile = File(...),
    language: str | None = Form(None),
    initial_prompt: str | None = Form(None),
    hotwords: str | None = Form(None),
) -> dict:
    model: WhisperModel | None = _state.get("model")
    if model is None:
        raise HTTPException(503, "model not loaded")

    suffix = Path(file.filename or "audio").suffix or ".bin"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        size = 0
        while chunk := file.file.read(1024 * 1024):
            size += len(chunk)
            if size > MAX_UPLOAD_BYTES:
                tmp.close()
                os.unlink(tmp.name)
                raise HTTPException(413, "file too large")
            tmp.write(chunk)
        path = tmp.name

    try:
        t0 = time.perf_counter()
        with _lock:
            segments_iter, info = model.transcribe(
                path,
                language=language or DEFAULT_LANGUAGE,
                initial_prompt=initial_prompt or None,
                # Attendee names bias decoding toward the right spelling ("Rayaan", not "Ryan").
                hotwords=hotwords or None,
                vad_filter=True,
                beam_size=5,
            )
            segments = [
                {"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip()}
                for s in segments_iter
                if s.text.strip()
            ]
        elapsed = time.perf_counter() - t0
    except Exception as e:  # noqa: BLE001
        log.exception("transcription failed")
        raise HTTPException(422, f"could not transcribe audio: {e}") from e
    finally:
        try:
            os.unlink(path)
        except OSError:
            pass

    log.info("transcribed %.0fs audio in %.1fs (%d segments)", info.duration, elapsed, len(segments))
    return {
        "text": " ".join(s["text"] for s in segments),
        "segments": segments,
        "language": info.language,
        "language_probability": round(info.language_probability, 3),
        "duration": round(info.duration, 2),
        "processing_seconds": round(elapsed, 2),
        "engine": f"whisper:{MODEL_NAME}@{_state['device']}",
    }
