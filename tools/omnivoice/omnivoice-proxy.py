#!/usr/bin/env python3
"""
omnivoice-proxy — Minimal OpenAI-compatible HTTP wrapper for OmniVoice on audio.cpp.

The proxy keeps the HTTP surface the Utsuwa client expects and forwards
synthesis to an audio.cpp `audiocpp_server` backend instead of loading PyTorch
into this process.

Start:
  python tools/omnivoice/omnivoice-proxy.py --backend http://127.0.0.1:11441

Endpoints:
  GET    /health                     — 200 when the backend is ready
  GET    /v1/models                 — OpenAI-compatible model list
  GET    /v1/voices                 — Preset voice list and cloned voices
  POST   /v1/voices/initialize      — Pre-generate a persistent preset profile
  DELETE /v1/voices/profile/{key}   — Delete a persistent preset profile
  POST   /v1/voices/profile/reset   — Regenerate a persistent preset profile
  POST   /v1/voices/clone           — Voice cloning (multipart)
  DELETE /v1/voices/clone/<id>      — Delete a cloned voice
  POST   /v1/audio/speech           — TTS with input, voice, speed, language

Voice consistency works like the PyTorch proxy: for each
(voice, instructions, language) a reference WAV is generated once through the
backend's voice design (deterministic seed) and reused as `voice_ref`. Clones
reuse the uploaded reference WAV directly.
"""

from __future__ import annotations

import argparse
import asyncio
import hmac
import json
import logging
import os
import shutil
import subprocess
import tempfile
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
import uvicorn
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response

from omnivoice_mapping import (
    build_speech_payload,
    deterministic_seed,
    is_valid_voice_id,
    profile_key,
    sanitize_instructions,
)

logger = logging.getLogger("omnivoice-proxy")

PRESETS: list[dict[str, str]] = [
    {"id": "alloy", "description": "female, young adult, moderate pitch, american accent"},
    {"id": "ash", "description": "male, young adult, low pitch, american accent"},
    {"id": "ballad", "description": "male, middle-aged, low pitch, british accent"},
    {"id": "cedar", "description": "male, middle-aged, low pitch, american accent"},
    {"id": "coral", "description": "female, young adult, high pitch, australian accent"},
    {"id": "echo", "description": "male, middle-aged, moderate pitch, canadian accent"},
    {"id": "fable", "description": "female, middle-aged, moderate pitch, british accent"},
    {"id": "marin", "description": "female, middle-aged, moderate pitch, canadian accent"},
    {"id": "nova", "description": "female, young adult, high pitch, american accent"},
    {"id": "onyx", "description": "male, middle-aged, very low pitch, british accent"},
    {"id": "sage", "description": "female, elderly, low pitch, british accent"},
    {"id": "shimmer", "description": "female, young adult, very high pitch, american accent"},
    {"id": "verse", "description": "male, young adult, moderate pitch, british accent"},
]

_PRESET_MAP: dict[str, str] = {p["id"]: p["description"] for p in PRESETS}

_client: httpx.AsyncClient | None = None
_semaphore: asyncio.Semaphore | None = None
_app_started = False
_voices_dir: Path | None = None

# Locks to prevent concurrent profile generation for the same key.
_profile_locks: dict[str, tuple[asyncio.Lock, int]] = {}


@asynccontextmanager
async def _profile_lock(key: str):
    """Serialize profile creation per key and drop the entry when idle."""
    lock, waiters = _profile_locks.get(key, (asyncio.Lock(), 0))
    _profile_locks[key] = (lock, waiters + 1)
    try:
        async with lock:
            yield
    finally:
        lock, waiters = _profile_locks[key]
        if waiters <= 1:
            _profile_locks.pop(key, None)
        else:
            _profile_locks[key] = (lock, waiters - 1)

# Path to the request audit log. Each line is JSON with timestamp, parameters
# and the input text as received by /v1/audio/speech. Off by default: the log
# contains full chat text. Opt in with OMNIVOICE_REQUEST_LOG=/path/to/file.
REQUEST_LOG_PATH = os.environ.get("OMNIVOICE_REQUEST_LOG", "")

# Uploaded reference audio is normalized to WAV; keep a bounded working set.
MAX_UPLOAD_BYTES = 25 * 1024 * 1024
MAX_REFERENCE_TEXT = 10_000

# Text used to generate the initial reference audio for a preset profile.
# Long enough to produce ~6 seconds of speech for a stable speaker embedding.
_PROFILE_SEED_TEXTS: dict[str, str] = {
    "de": "Guten Tag, mein Name ist dein Sprachassistent. Ich freue mich sehr, dir heute beim Lernen zu helfen. Lass uns gemeinsam beginnen.",
    "en": "Hello, my name is your language assistant. I am very happy to help you learn today. Let us get started together and have a great session.",
    "es": "Hola, mi nombre es tu asistente de idiomas. Estoy muy contento de ayudarte a aprender hoy. Comencemos juntos esta sesión.",
    "fr": "Bonjour, je suis votre assistant linguistique. Je suis très heureux de vous aider à apprendre aujourd'hui. Commençons ensemble.",
    "it": "Buongiorno, sono il tuo assistente linguistico. Sono molto felice di aiutarti a imparare oggi. Iniziamo insieme questa sessione.",
    "pt": "Olá, sou o seu assistente de idiomas. Estou muito feliz em ajudá-lo a aprender hoje. Vamos começar juntos esta sessão.",
    "ja": "こんにちは、私はあなたの言語アシスタントです。今日あなたの学習をお手伝いできてとても嬉しいです。一緒に始めましょう。",
    "ko": "안녕하세요, 저는 여러분의 언어 도우미입니다. 오늘 여러분의 학습을 도와드리게 되어 매우 기쁩니다. 함께 시작합시다.",
    "zh": "你好，我是你的语言助手。今天能帮助你学习我非常高兴。让我们一起开始吧。",
    "ru": "Здравствуйте, я ваш языковой ассистент. Я очень рад помочь вам учиться сегодня. Давайте начнём вместе.",
    "nl": "Hallo, ik ben je taalassistent. Ik ben heel blij om je vandaag te helpen met leren. Laten we samen beginnen.",
    "pl": "Cześć, jestem twoim asystentem językowym. Bardzo się cieszę, że mogę ci dziś pomóc w nauce. Zacznijmy razem.",
    "tr": "Merhaba, ben senin dil asistanınım. Bugün öğrenmene yardımcı olmaktan çok mutluyum. Birlikte başlayalım.",
    "sv": "Hej, jag är din språkassistent. Jag är väldigt glad att hjälpa dig att lära dig idag. Låt oss börja tillsammans.",
    "ar": "مرحبا، أنا مساعدك اللغوي. أنا سعيد جدا بمساعدتك في التعلم اليوم. لنبدأ معا.",
}

_PROFILE_SEED_DEFAULT = "Hello, I am your language learning companion. I look forward to helping you practice and improve your skills today. Let us begin."


def _verify_token(authorization: str | None = Header(None)) -> None:
    """Require a Bearer token when the proxy is configured with --auth-token."""
    cfg = app.state.cfg
    token = getattr(cfg, "auth_token", None) or os.environ.get("OMNIVOICE_AUTH_TOKEN")
    if not token:
        return
    if not authorization:
        raise HTTPException(status_code=401, detail="Missing Authorization header")
    scheme, _, provided = authorization.partition(" ")
    if scheme.lower() != "bearer" or not hmac.compare_digest(provided, token):
        raise HTTPException(status_code=403, detail="Invalid authorization token")


def log_speech_request(payload: dict[str, Any]) -> None:
    """Append a normalised JSON record of the speech request to the audit log."""
    path = REQUEST_LOG_PATH
    if not path:
        return
    record = {
        "timestamp": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "voice": payload.get("voice"),
        "instructions": payload.get("instructions"),
        "language": payload.get("language"),
        "speed": payload.get("speed"),
        "num_step": payload.get("num_step"),
        "position_temperature": payload.get("position_temperature"),
        "class_temperature": payload.get("class_temperature"),
        "input": payload.get("input"),
    }
    try:
        with open(path, "a", encoding="utf-8") as f:
            f.write(json.dumps(record, ensure_ascii=False) + "\n")
    except Exception as e:
        logger.warning("failed to write request log: %s", e)


def _get_voice_dir() -> Path:
    return _voices_dir or Path.home() / ".omnivoice-proxy" / "voices"


def _clone_paths(clone_id: str) -> tuple[Path, Path]:
    """Resolve a clone id to its WAV/TXT files without leaving the voices dir."""
    if not is_valid_voice_id(clone_id):
        raise HTTPException(status_code=400, detail="Invalid clone id")
    base = _get_voice_dir().resolve()
    wav_path = (base / f"{clone_id}.wav").resolve()
    txt_path = (base / f"{clone_id}.txt").resolve()
    if not wav_path.is_relative_to(base) or not txt_path.is_relative_to(base):
        raise HTTPException(status_code=400, detail="Invalid clone id")
    return wav_path, txt_path


def _get_profiles_dir() -> Path:
    """Directory for auto-generated persistent preset profiles."""
    d = _get_voice_dir() / "profiles"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _profile_paths(key: str) -> tuple[Path, Path]:
    d = _get_profiles_dir()
    return d / f"{key}.wav", d / f"{key}.txt"


def _list_clones() -> list[str]:
    d = _get_voice_dir()
    if not d.exists():
        return []
    # Only list direct .wav files (not the profiles subdirectory).
    return sorted(p.stem for p in d.glob("*.wav"))


async def _post_speech(payload: dict[str, Any]) -> bytes:
    """POST a synthesis request to the audio.cpp backend and return WAV bytes."""
    assert _client is not None
    assert _semaphore is not None
    async with _semaphore:
        try:
            response = await _client.post(
                f"{app.state.cfg.backend}/v1/audio/speech",
                content=json.dumps(payload).encode(),
                headers={"Content-Type": "application/json"},
                timeout=float(getattr(app.state.cfg, "backend_timeout", 300.0)),
            )
        except httpx.HTTPError as e:
            logger.warning("backend request failed: %s", e)
            raise HTTPException(status_code=502, detail="The speech backend is unavailable") from None
    if response.status_code != 200:
        logger.warning(
            "backend returned %d (%d bytes)", response.status_code, len(response.content)
        )
        raise HTTPException(status_code=502, detail="The speech backend failed")
    if not response.content:
        raise HTTPException(status_code=502, detail="The speech backend returned no audio")
    return response.content


async def _get_or_create_profile(
    voice: str, instructions: str, language: str
) -> tuple[bytes, str] | None:
    """Load an existing preset profile or create one on-demand.

    Returns the reference WAV bytes and its transcript, or None if generation
    fails. Generation is serialized per profile key to avoid duplicate work.
    """
    key = profile_key(voice, instructions, language)
    wav_path, txt_path = _profile_paths(key)

    # Fast path: profile already exists.
    if wav_path.exists() and txt_path.exists():
        return wav_path.read_bytes(), txt_path.read_text(encoding="utf-8")

    async with _profile_lock(key):
        # Re-check after acquiring the lock (another request may have created it).
        if wav_path.exists() and txt_path.exists():
            return wav_path.read_bytes(), txt_path.read_text(encoding="utf-8")

        logger.info("Generating persistent profile: voice=%r lang=%r instructions=%r", voice, language, instructions)

        seed_text = _PROFILE_SEED_TEXTS.get(language.lower()[:2], _PROFILE_SEED_DEFAULT)
        payload = {
            "model": app.state.cfg.model_id,
            "input": seed_text,
            "response_format": "wav",
            "language": language or "en",
            "seed": deterministic_seed(key),
            "options": {"instruction": instructions, "num_inference_steps": 32},
        }

        try:
            wav = await _post_speech(payload)
            # A WAV header alone is ~44 bytes; less than 4 KiB is unusable.
            if len(wav) < 4096:
                raise ValueError(f"Generated reference too short: {len(wav)} bytes")

            # Save atomically (write to temp, then move into place). The
            # temporary names keep the original suffix so wav and txt cannot
            # collide on the same stem.
            tmp_wav = wav_path.parent / f"{wav_path.name}.tmp"
            tmp_txt = txt_path.parent / f"{txt_path.name}.tmp"
            tmp_wav.write_bytes(wav)
            tmp_txt.write_text(seed_text, encoding="utf-8")
            shutil.move(str(tmp_wav), str(wav_path))
            shutil.move(str(tmp_txt), str(txt_path))

            # Remove stale error marker if present.
            err_path = wav_path.with_suffix(".error")
            if err_path.exists():
                err_path.unlink()

            logger.info("Profile saved: %s", wav_path.name)
            return wav, seed_text

        except HTTPException as e:
            logger.error("Failed to generate profile for %s: %s", key, e.detail)
            try:
                wav_path.with_suffix(".error").write_text(str(e.detail), encoding="utf-8")
            except OSError:
                pass
            return None
        except Exception as e:
            logger.error("Failed to generate profile for %s: %s", key, e)
            try:
                wav_path.with_suffix(".error").write_text(str(e), encoding="utf-8")
            except OSError:
                pass
            return None


async def _generate(
    text: str,
    *,
    voice: str = "",
    instructions: str = "",
    language: str = "en",
    speed: float = 1.0,
    num_step: int | None = None,
    position_temperature: float | None = None,
    class_temperature: float | None = None,
    postprocess_output: bool | None = None,
    duration: float | None = None,
    guidance_scale: float | None = None,
) -> bytes:
    """Resolve the voice and return WAV bytes from the audio.cpp backend."""
    assert _client is not None
    assert _semaphore is not None

    voice_ref: bytes | None = None
    reference_text = ""
    instruction = ""

    if voice.startswith("clone:"):
        clone_id = voice.replace("clone:", "", 1)
        wav_path, txt_path = _clone_paths(clone_id)
        if not wav_path.exists():
            raise HTTPException(status_code=404, detail=f"Clone '{clone_id}' not found")
        voice_ref = wav_path.read_bytes()
        reference_text = txt_path.read_text(encoding="utf-8") if txt_path.exists() else ""
    elif voice in _PRESET_MAP or instructions:
        # Resolve the effective design instructions.
        effective_instructions = instructions or _PRESET_MAP.get(voice, "")
        effective_language = language or "en"

        # Try to use a persistent profile for voice consistency.
        profile = await _get_or_create_profile(
            voice or "custom", effective_instructions, effective_language
        )
        if profile is not None:
            voice_ref, reference_text = profile
        else:
            # Fallback: let the backend design a voice inline. Less consistent,
            # but the request still produces speech.
            instruction = effective_instructions
            logger.warning("Using instruction fallback (no persistent profile) for voice=%r", voice)

    payload = build_speech_payload(
        model_id=app.state.cfg.model_id,
        text=text,
        language=language,
        voice_ref=voice_ref,
        reference_text=reference_text,
        instruction=instruction,
        speed=speed,
        num_step=num_step,
        position_temperature=position_temperature,
        class_temperature=class_temperature,
        duration=duration,
        guidance_scale=guidance_scale,
        postprocess_output=postprocess_output,
    )

    logger.info(
        "synthesize: chars=%d voice=%r language=%r speed=%s num_step=%s pos_temp=%s class_temp=%s",
        len(text),
        voice,
        language,
        speed,
        num_step,
        position_temperature,
        class_temperature,
    )

    # The model occasionally returns (near-)empty audio for very short inputs.
    # Retry a few times so a single word is actually spoken.
    wav = b""
    for attempt in range(3):
        wav = await _post_speech(payload)
        if len(wav) >= 4096:
            break
        logger.warning(
            "Near-empty synthesis result (attempt %d/3, %d bytes, %d chars)",
            attempt + 1,
            len(wav),
            len(text),
        )
    return wav


@asynccontextmanager
async def _lifespan(app: FastAPI):
    global _app_started, _client
    cfg = app.state.cfg
    _client = httpx.AsyncClient()
    _app_started = True
    logger.info("Forwarding to audio.cpp backend at %s", cfg.backend)
    yield
    _app_started = False
    if _client is not None:
        await _client.aclose()
    _client = None


app = FastAPI(title="omnivoice-proxy", lifespan=_lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail},
        headers={"Access-Control-Allow-Origin": "*"},
    )


@app.exception_handler(Exception)
async def generic_exception_handler(request: Request, exc: Exception):
    logger.exception("unhandled proxy error", exc_info=exc)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal proxy error"},
        headers={"Access-Control-Allow-Origin": "*"},
    )


@app.get("/health")
async def health():
    if not _app_started or _client is None:
        raise HTTPException(status_code=503, detail="Proxy is starting")
    try:
        response = await _client.get(f"{app.state.cfg.backend}/health", timeout=5.0)
    except httpx.HTTPError:
        raise HTTPException(status_code=503, detail="Backend not ready") from None
    if response.status_code != 200:
        raise HTTPException(status_code=503, detail="Backend not ready")
    return {"status": "ok"}


@app.get("/v1/models", dependencies=[Depends(_verify_token)])
async def list_models():
    return {"object": "list", "data": [{"id": "omnivoice", "object": "model"}]}


@app.get("/v1/voices", dependencies=[Depends(_verify_token)])
async def list_voices():
    clones = _list_clones()
    return {
        "presets": PRESETS,
        "clones": [{"id": f"clone:{c}", "name": c} for c in clones],
    }


@app.post("/v1/voices/initialize", dependencies=[Depends(_verify_token)])
async def initialize_voice(request: Request):
    """Pre-generate a persistent voice profile for a preset + language.

    Call this from the settings UI when the user selects or changes a voice
    so the first chat message doesn't incur the profile generation delay.

    Body: {"voice": "alloy", "instructions": "...", "language": "de"}
    """
    body = await request.json()
    voice = body.get("voice", "")
    instructions = sanitize_instructions(body.get("instructions", ""))
    language = body.get("language", "en")

    if not voice and not instructions:
        raise HTTPException(status_code=400, detail="'voice' or 'instructions' required")

    effective_instructions = instructions or _PRESET_MAP.get(voice, "")
    if not effective_instructions:
        raise HTTPException(status_code=400, detail=f"Unknown voice '{voice}' and no instructions provided")

    profile = await _get_or_create_profile(voice or "custom", effective_instructions, language)
    status = "ready" if profile is not None else "error"
    key = profile_key(voice or "custom", effective_instructions, language)
    return {"status": status, "profile_key": key}


@app.delete("/v1/voices/profile/{profile_key}", dependencies=[Depends(_verify_token)])
async def delete_profile(profile_key: str):
    """Delete a persistent preset profile to force regeneration."""
    wav_path, txt_path = _profile_paths(profile_key)
    if not wav_path.exists() and not txt_path.exists():
        raise HTTPException(status_code=404, detail=f"Profile '{profile_key}' not found")
    wav_path.unlink(missing_ok=True)
    txt_path.unlink(missing_ok=True)
    err = wav_path.with_suffix(".error")
    err.unlink(missing_ok=True)
    return {"deleted": profile_key}


@app.post("/v1/voices/profile/reset", dependencies=[Depends(_verify_token)])
async def reset_profile(request: Request):
    """Delete and immediately regenerate a persistent preset profile.

    Body: {"voice": "alloy", "instructions": "...", "language": "de"}
    Returns the same payload as /v1/voices/initialize.
    """
    body = await request.json()
    voice = body.get("voice", "")
    instructions = sanitize_instructions(body.get("instructions", ""))
    language = body.get("language", "en")

    if not voice and not instructions:
        raise HTTPException(status_code=400, detail="'voice' or 'instructions' required")

    effective_instructions = instructions or _PRESET_MAP.get(voice, "")
    if not effective_instructions:
        raise HTTPException(status_code=400, detail=f"Unknown voice '{voice}' and no instructions provided")

    # Back up the existing profile so we can roll back if regeneration fails.
    key = profile_key(voice or "custom", effective_instructions, language)
    wav_path, txt_path = _profile_paths(key)
    backup_wav = wav_path.parent / f"{wav_path.name}.bak"
    backup_txt = txt_path.parent / f"{txt_path.name}.bak"
    had_existing = wav_path.exists() and txt_path.exists()
    if had_existing:
        shutil.copy2(str(wav_path), str(backup_wav))
        shutil.copy2(str(txt_path), str(backup_txt))
    wav_path.unlink(missing_ok=True)
    txt_path.unlink(missing_ok=True)
    err = wav_path.with_suffix(".error")
    err.unlink(missing_ok=True)

    profile = await _get_or_create_profile(voice or "custom", effective_instructions, language)
    if profile is None:
        # Restore the previous profile so the voice keeps working.
        if had_existing and backup_wav.exists() and backup_txt.exists():
            shutil.move(str(backup_wav), str(wav_path))
            shutil.move(str(backup_txt), str(txt_path))
            err.unlink(missing_ok=True)
        backup_wav.unlink(missing_ok=True)
        backup_txt.unlink(missing_ok=True)
        return {"status": "error", "profile_key": key}

    backup_wav.unlink(missing_ok=True)
    backup_txt.unlink(missing_ok=True)
    return {"status": "ready", "profile_key": key}


@app.post("/v1/voices/clone", dependencies=[Depends(_verify_token)])
async def clone_voice(
    ref_audio: UploadFile = File(...),
    voice_id: str = Form(...),
    ref_text: str = Form(""),
):
    if not is_valid_voice_id(voice_id):
        raise HTTPException(status_code=400, detail="voice_id must be alphanumeric (dashes/underscores allowed)")

    _get_voice_dir().mkdir(parents=True, exist_ok=True)

    if len(ref_text) > MAX_REFERENCE_TEXT:
        raise HTTPException(status_code=400, detail="Reference text is too long")

    suffix = Path(ref_audio.filename or "audio.wav").suffix or ".wav"
    file_bytes = await ref_audio.read(MAX_UPLOAD_BYTES + 1)
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Uploaded audio file is empty")
    if len(file_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Uploaded audio file is too large")

    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(file_bytes)
        tmp_path = tmp.name

    # Normalize to a clean 24 kHz mono WAV that the backend can ingest.
    # This also repairs files with broken headers or non-PCM content.
    normalized_path = tmp_path + ".normalized.wav"
    try:
        try:
            subprocess.run(
                [
                    "ffmpeg",
                    "-y",
                    "-i", tmp_path,
                    "-ar", "24000",
                    "-ac", "1",
                    "-c:a", "pcm_s16le",
                    normalized_path,
                ],
                capture_output=True,
                text=True,
                check=True,
            )
        except subprocess.CalledProcessError as e:
            logger.error("ffmpeg normalization failed: %s", e.stderr)
            raise HTTPException(
                status_code=400, detail="Could not normalize the uploaded audio"
            ) from None

        if Path(normalized_path).stat().st_size < 4096:
            raise HTTPException(status_code=400, detail="Normalized audio too short")

        shutil.move(normalized_path, str(_get_voice_dir() / f"{voice_id}.wav"))
        (_get_voice_dir() / f"{voice_id}.txt").write_text(ref_text or "", encoding="utf-8")
    finally:
        for p in (tmp_path, normalized_path):
            try:
                os.unlink(p)
            except FileNotFoundError:
                pass

    return {"id": f"clone:{voice_id}"}


@app.delete("/v1/voices/clone/{clone_id}", dependencies=[Depends(_verify_token)])
async def delete_clone(clone_id: str):
    wav_path, txt_path = _clone_paths(clone_id)
    if not wav_path.exists() and not txt_path.exists():
        raise HTTPException(status_code=404, detail=f"Clone '{clone_id}' not found")
    wav_path.unlink(missing_ok=True)
    txt_path.unlink(missing_ok=True)
    return {"deleted": clone_id}


def _optional_number(body: dict[str, Any], key: str, caster: Any):
    value = body.get(key)
    if value is None:
        return None
    try:
        return caster(value)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail=f"'{key}' must be a number") from None


@app.post("/v1/audio/speech", dependencies=[Depends(_verify_token)])
async def speech(request: Request):
    try:
        body = await request.json()
    except ValueError:
        raise HTTPException(status_code=400, detail="Request body must be valid JSON") from None
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail="Request body must be a JSON object")

    text = body.get("input", "")
    if not isinstance(text, str) or not text.strip():
        raise HTTPException(status_code=400, detail="'input' is required")

    voice = body.get("voice", "")
    if not isinstance(voice, str):
        raise HTTPException(status_code=400, detail="'voice' must be a string")
    instructions = sanitize_instructions(body.get("instructions", ""))
    language = body.get("language", "en")
    if not isinstance(language, str):
        raise HTTPException(status_code=400, detail="'language' must be a string")
    speed_default = body.get("speed")
    speed = 1.0 if speed_default is None else _optional_number(body, "speed", float)
    postprocess_output = body.get("postprocess_output")
    if postprocess_output is not None and not isinstance(postprocess_output, bool):
        raise HTTPException(status_code=400, detail="'postprocess_output' must be a boolean")

    log_speech_request(body)

    wav = await _generate(
        text,
        voice=voice,
        instructions=instructions,
        language=language,
        speed=speed,
        num_step=_optional_number(body, "num_step", int),
        position_temperature=_optional_number(body, "position_temperature", float),
        class_temperature=_optional_number(body, "class_temperature", float),
        postprocess_output=postprocess_output,
        duration=_optional_number(body, "duration", float),
        guidance_scale=_optional_number(body, "guidance_scale", float),
    )
    return Response(content=wav, media_type="audio/wav")


def _parse_args():
    p = argparse.ArgumentParser(description="omnivoice-proxy")
    p.add_argument("--host", default="127.0.0.1", help="Host to bind to (default: 127.0.0.1)")
    p.add_argument("--port", type=int, default=8881)
    p.add_argument(
        "--backend",
        default=os.environ.get("OMNIVOICE_BACKEND") or "http://127.0.0.1:11441",
        help="audio.cpp server base URL (env: OMNIVOICE_BACKEND)",
    )
    p.add_argument("--model-id", default="omnivoice", help="audio.cpp model id to call")
    p.add_argument("--max-concurrent", type=int, default=1, help="Max concurrent backend requests")
    p.add_argument(
        "--backend-timeout",
        type=float,
        default=float(os.environ.get("OMNIVOICE_BACKEND_TIMEOUT") or 300.0),
        help="Per-request backend timeout in seconds (env: OMNIVOICE_BACKEND_TIMEOUT)",
    )
    p.add_argument("--voices-dir", default=None, help="Directory for cloned voices and persistent preset profiles")
    p.add_argument(
        "--auth-token",
        default=os.environ.get("OMNIVOICE_AUTH_TOKEN") or None,
        help="Optional Bearer token required by all endpoints except /health (env: OMNIVOICE_AUTH_TOKEN)",
    )
    return p.parse_args()


def main():
    args = _parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")

    global _voices_dir, _semaphore
    if args.voices_dir:
        _voices_dir = Path(args.voices_dir)
    _semaphore = asyncio.Semaphore(args.max_concurrent)

    voices = _get_voice_dir()
    try:
        voices.mkdir(parents=True, exist_ok=True)
        probe = voices / ".write-probe"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink()
    except OSError as e:
        logger.warning(
            "voices directory %s is not writable (uid=%s): %s; clone uploads and "
            "profile generation will fail until the directory is writable",
            voices,
            os.getuid(),
            e,
        )

    app.state.cfg = args
    uvicorn.run(app, host=args.host, port=args.port, log_level="info")


if __name__ == "__main__":
    main()
