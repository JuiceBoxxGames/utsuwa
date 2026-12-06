"""Pure request mapping for the OmniVoice proxy.

Kept free of FastAPI, httpx and model imports so it can be unit-tested without
network access or a running backend.
"""

from __future__ import annotations

import base64
import hashlib
import re
from typing import Any


def profile_key(voice: str, instructions: str, language: str) -> str:
    """Build a stable filesystem-safe key for a preset profile.

    The key includes language because cross-lingual prompts produce accented
    speech. Each language gets its own native-sounding reference prompt.
    """
    norm_instr = ", ".join(sorted(p.strip() for p in instructions.lower().split(",")))
    raw = f"{voice}|{norm_instr}|{language.lower()}"
    short_hash = hashlib.sha256(raw.encode()).hexdigest()[:12]
    # voice and language come from the request body; allowlist them so the key
    # can never contain path separators. Uniqueness lives in the hash.
    safe_voice = re.sub(r"[^A-Za-z0-9_-]", "_", voice)[:20]
    safe_lang = re.sub(r"[^A-Za-z0-9_-]", "_", (language or "auto").lower())[:10]
    return f"{safe_voice}_{safe_lang}_{short_hash}"


def is_valid_voice_id(value: str) -> bool:
    """Reject clone ids that cannot be a plain file name in the voices dir."""
    return bool(value) and len(value) <= 64 and re.fullmatch(r"[A-Za-z0-9_-]+", value) is not None


def deterministic_seed(key: str) -> int:
    """Stable seed so a reference profile is reproducible across restarts."""
    return int(hashlib.sha256(key.encode()).hexdigest()[:8], 16) & 0x7FFFFFFF


def sanitize_instructions(instructions: Any) -> str:
    """Normalize user-supplied design instructions for profile keys and TTS.

    Keeps printable characters, collapses whitespace, and limits length. This
    prevents odd characters from disturbing the profile-key hash or the
    downstream prompt.
    """
    if not isinstance(instructions, str):
        return ""
    cleaned = "".join(ch for ch in instructions if ch.isprintable())
    cleaned = " ".join(cleaned.split())
    return cleaned[:200]


def build_speech_payload(
    *,
    model_id: str,
    text: str,
    language: str,
    voice_ref: bytes | None,
    reference_text: str,
    instruction: str,
    speed: float = 1.0,
    num_step: int | None = None,
    position_temperature: float | None = None,
    class_temperature: float | None = None,
    duration: float | None = None,
    guidance_scale: float | None = None,
    postprocess_output: bool | None = None,
) -> dict[str, Any]:
    """Map the Utsuwa request onto an audio.cpp /v1/audio/speech payload.

    Optional fields are only sent when set, so backend defaults stay intact.
    """
    payload: dict[str, Any] = {
        "model": model_id,
        "input": text,
        "response_format": "wav",
        "language": language or "en",
    }

    if voice_ref is not None:
        payload["voice_ref"] = {"type": "base64", "data": base64.b64encode(voice_ref).decode()}
        payload["reference_text"] = reference_text
        # Low temperatures keep a reused reference voice consistent.
        if position_temperature is None:
            position_temperature = 1.0
        if class_temperature is None:
            class_temperature = 0.2
    elif instruction:
        payload["options"] = {"instruction": instruction}

    options: dict[str, Any] = dict(payload.get("options") or {})
    if num_step is not None:
        options["num_inference_steps"] = int(num_step)
    if position_temperature is not None:
        options["position_temperature"] = float(position_temperature)
    if class_temperature is not None:
        options["class_temperature"] = float(class_temperature)
    if duration is not None:
        options["duration_sec"] = float(duration)
    if guidance_scale is not None:
        options["guidance_scale"] = float(guidance_scale)
    if postprocess_output is not None:
        options["postprocess_output"] = bool(postprocess_output)
    if options:
        payload["options"] = options

    if speed != 1.0:
        payload["speed"] = float(speed)

    return payload
