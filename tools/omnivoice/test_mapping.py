#!/usr/bin/env python3
"""Unit tests for the OmniVoice request mapping (no network, no model)."""

from __future__ import annotations

import base64
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from omnivoice_mapping import (  # noqa: E402
    build_speech_payload,
    deterministic_seed,
    is_valid_voice_id,
    profile_key,
    sanitize_instructions,
)


class VoiceIdTest(unittest.TestCase):
    def test_accepts_plain_names(self):
        for value in ("Frech_DE", "Lidl-ES", "anna", "a1"):
            self.assertTrue(is_valid_voice_id(value), value)

    def test_rejects_path_material_and_empty_values(self):
        for value in ("", "../evil", "a/b", "..", "a b", "a" * 65):
            self.assertFalse(is_valid_voice_id(value), value)


class BuildSpeechPayloadTest(unittest.TestCase):
    def test_clone_reference_becomes_base64_with_consistent_defaults(self):
        payload = build_speech_payload(
            model_id="omnivoice",
            text="Hallo",
            language="de",
            voice_ref=b"RIFFdata",
            reference_text="Guten Tag",
            instruction="",
        )
        self.assertEqual(payload["voice_ref"]["type"], "base64")
        self.assertEqual(base64.b64decode(payload["voice_ref"]["data"]), b"RIFFdata")
        self.assertEqual(payload["reference_text"], "Guten Tag")
        self.assertEqual(payload["options"]["position_temperature"], 1.0)
        self.assertEqual(payload["options"]["class_temperature"], 0.2)
        self.assertNotIn("instruction", payload["options"])
        self.assertNotIn("speed", payload)

    def test_instruction_fallback_does_not_set_reference(self):
        payload = build_speech_payload(
            model_id="omnivoice",
            text="Hallo",
            language="de",
            voice_ref=None,
            reference_text="",
            instruction="female, low pitch",
        )
        self.assertNotIn("voice_ref", payload)
        self.assertNotIn("reference_text", payload)
        self.assertEqual(payload["options"], {"instruction": "female, low pitch"})

    def test_optional_fields_are_only_sent_when_set(self):
        payload = build_speech_payload(
            model_id="omnivoice",
            text="Hallo",
            language="de",
            voice_ref=None,
            reference_text="",
            instruction="",
            speed=1.25,
            num_step=16,
            position_temperature=0.9,
            class_temperature=0.1,
            duration=2.5,
            guidance_scale=1.5,
            postprocess_output=True,
        )
        self.assertEqual(payload["speed"], 1.25)
        self.assertEqual(
            payload["options"],
            {
                "num_inference_steps": 16,
                "position_temperature": 0.9,
                "class_temperature": 0.1,
                "duration_sec": 2.5,
                "guidance_scale": 1.5,
                "postprocess_output": True,
            },
        )

    def test_explicit_temperatures_override_clone_defaults(self):
        payload = build_speech_payload(
            model_id="omnivoice",
            text="Hallo",
            language="de",
            voice_ref=b"x",
            reference_text="ref",
            instruction="",
            position_temperature=1.3,
            class_temperature=0.4,
        )
        self.assertEqual(payload["options"]["position_temperature"], 1.3)
        self.assertEqual(payload["options"]["class_temperature"], 0.4)


class ProfileKeyTest(unittest.TestCase):
    def test_instruction_order_and_case_do_not_change_the_key(self):
        a = profile_key("alloy", "female, low pitch", "de")
        b = profile_key("alloy", "LOW PITCH, female", "DE")
        self.assertEqual(a, b)

    def test_language_is_part_of_the_key(self):
        self.assertNotEqual(profile_key("alloy", "female", "de"), profile_key("alloy", "female", "es"))

    def test_path_separators_cannot_escape_the_profiles_directory(self):
        key = profile_key("../evil", "female", "../../etc")
        self.assertNotIn("/", key)
        self.assertNotIn("..", key.split("_")[0])

    def test_seed_is_stable_and_in_signed_31_bit_range(self):
        seed = deterministic_seed("alloy_de_abc123")
        self.assertEqual(seed, deterministic_seed("alloy_de_abc123"))
        self.assertLess(seed, 2**31)


class SanitizeInstructionsTest(unittest.TestCase):
    def test_non_string_and_control_characters(self):
        self.assertEqual(sanitize_instructions(None), "")
        self.assertEqual(sanitize_instructions("a\x00b\nc"), "abc")

    def test_length_is_capped(self):
        self.assertEqual(len(sanitize_instructions("x" * 400)), 200)


if __name__ == "__main__":
    unittest.main()
