#!/usr/bin/env python3
"""
Generate a 30-second CareerBud walkthrough video (Create New -> Import CV ->
Update CV & 5-Tab Map -> Preview & Export) and optional voiceover narration
using the official Google GenAI SDK (`google-genai`) and Interactions API.

Models used:
  - Video: gemini-omni-1.2-flash (3-turn chained 10s generation + extensions)
  - Voiceover (optional --with-narration): gemini-3.8-flash-tts (v1beta)
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import sys
import time
from pathlib import Path

from google import genai
from google.genai import errors, types

REPO_ROOT = Path(__file__).resolve().parent.parent
MEDIA_DIR = REPO_ROOT / "media"
FRAMES_DIR = MEDIA_DIR / "frames"

VIDEO_MODEL = "gemini-omni-1.2-flash"
TTS_MODEL = "gemini-3.8-flash-tts"

KEYFRAMES = [
    FRAMES_DIR / "01-create-new.png",
    FRAMES_DIR / "02-import-cv.png",
    FRAMES_DIR / "03-tab-role.png",
    FRAMES_DIR / "05-tab-evidence.png",
    FRAMES_DIR / "08-preview-export.png",
]

NARRATION_TRANSCRIPT = (
    "Welcome to CareerBud. <short pause> "
    "Step one, create a new CV from the home screen: paste a vacancy link or advert, "
    "or choose Build a general CV to hide vacancy-only cards, then pick Learner or Professional. <short pause> "
    "Step two, import an existing PDF, Word, or text CV privately in your browser, "
    "tick only the suggested fields you want to copy, and confirm. <short pause> "
    "Step three, update your CV across five clear tabs: "
    "Role holds your application slot, target employer with Google Sheets sync, pasted advert, "
    "our zero-cost offline evidence-vs-advert gap checker, and contact details; "
    "Profile holds your headline, summary, three proof highlights, and skills; "
    "Evidence holds work experience, NQF or WIL qualifications, and an optional portfolio link; "
    "Letter holds your cover letter and document style; "
    "and Practice gives you outreach scripts and the ninety-second interview simulator. <short pause> "
    "Step four, open Preview documents to inspect your CV, cover letter, and interview cards, "
    "then Print or Save as PDF, download an editable Word file or export directly to Google Docs, "
    "or save a Share Code."
)


def sanitize_error(err: Exception) -> str:
    """Redact API keys, tokens, and raw bodies from error messages."""
    text = str(err)
    key = os.environ.get("GEMINI_API_KEY", "")
    if key and len(key) >= 8:
        text = text.replace(key, "[REDACTED_KEY]")
    text = re.sub(r"AIza[0-9A-Za-z_\-]{20,}", "[REDACTED_KEY]", text)
    text = re.sub(r"AQ\.[0-9A-Za-z_\-]{20,}", "[REDACTED_KEY]", text)
    text = re.sub(r"Bearer\s+[A-Za-z0-9_\-\.]+", "Bearer [REDACTED_TOKEN]", text, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", text).strip()[:500]


def validate_keyframes() -> list[Path]:
    """Verify all required keyframe PNG files exist and are non-empty."""
    missing = [str(p) for p in KEYFRAMES if not p.is_file() or p.stat().st_size == 0]
    if missing:
        raise FileNotFoundError(
            "Missing keyframe images. Run `node scripts/build_intro_video.mjs` first: "
            + ", ".join(missing)
        )
    return KEYFRAMES


def upload_and_wait(client: genai.Client, file_path: Path) -> tuple[str, str]:
    """Upload a local PNG via Files API and poll until ACTIVE."""
    uploaded = client.files.upload(file=str(file_path))
    name = uploaded.name
    deadline = time.monotonic() + 180
    while time.monotonic() < deadline:
        current = client.files.get(name=name)
        state = getattr(getattr(current, "state", None), "name", getattr(current, "state", ""))
        if str(state).upper() == "ACTIVE":
            uri = getattr(current, "uri", None) or f"https://generativelanguage.googleapis.com/{name}"
            mime = getattr(current, "mime_type", None) or "image/png"
            return uri, mime
        if str(state).upper() == "FAILED":
            raise RuntimeError(f"File processing failed for {file_path.name}")
        time.sleep(2)
    raise TimeoutError(f"Timed out waiting for uploaded file {file_path.name} to become ACTIVE")


def build_turn_specs(uris: dict[str, tuple[str, str]], resolution: str) -> list[dict]:
    """Construct the 3-turn 30s Gemini Omni 1.2 Flash payload specs."""
    f1_uri, f1_mime = uris["01-create-new.png"]
    f2_uri, f2_mime = uris["02-import-cv.png"]
    f3_uri, f3_mime = uris["03-tab-role.png"]
    f5_uri, f5_mime = uris["05-tab-evidence.png"]
    f8_uri, f8_mime = uris["08-preview-export.png"]

    return [
        {
            "turn": 1,
            "label": "Create New + Import CV (0s-10s)",
            "model": VIDEO_MODEL,
            "input": [
                {"type": "image", "uri": f1_uri, "mime_type": f1_mime},
                {"type": "image", "uri": f2_uri, "mime_type": f2_mime},
                {
                    "type": "text",
                    "text": (
                        "Clean, crisp software product walkthrough animation. Use the first image as the "
                        "starting frame showing the CareerBud landing page. Smoothly highlight selecting "
                        "a vacancy or general CV and pathway, then transition cleanly to the second image "
                        "showing the local Import CV dialog where extracted PDF/DOCX/TXT suggestions are "
                        "checked and confirmed. Keep UI typography sharp and legible. Subtle ambient studio "
                        "chime, no dialogue."
                    ),
                },
            ],
            "response_format": {
                "type": "video",
                "delivery": "uri",
                "aspect_ratio": "16:9",
                "resolution": resolution,
                "duration": "10s",
            },
        },
        {
            "turn": 2,
            "label": "Update CV & 5-Tab Map (10s-20s extension)",
            "model": VIDEO_MODEL,
            "previous_interaction_id": "<turn_1_interaction_id>",
            "input": [
                {"type": "image", "uri": f3_uri, "mime_type": f3_mime},
                {"type": "image", "uri": f5_uri, "mime_type": f5_mime},
                {
                    "type": "text",
                    "text": (
                        "Extend this video smoothly into the CareerBud workspace shown in the first "
                        "reference image, guiding viewers through updating fields across the five tabs: "
                        "Role for employer with Google Sheets sync, pasted vacancy, the offline zero-cost "
                        "evidence-vs-advert gap checker, and contact details; Profile for headline and skills; "
                        "then transitioning to the second reference image showing Evidence for experience, "
                        "NQF or WIL qualifications, and portfolio QR, followed by Letter and Practice. "
                        "Keep UI clean and readable, gentle tech background music, no dialogue."
                    ),
                },
            ],
            "response_format": {
                "type": "video",
                "delivery": "uri",
                "aspect_ratio": "16:9",
                "resolution": resolution,
                "duration": "10s",
            },
        },
        {
            "turn": 3,
            "label": "Preview & Export (20s-30s extension)",
            "model": VIDEO_MODEL,
            "previous_interaction_id": "<turn_2_interaction_id>",
            "input": [
                {"type": "image", "uri": f8_uri, "mime_type": f8_mime},
                {
                    "type": "text",
                    "text": (
                        "Extend this video smoothly to the final preview screen shown in the reference "
                        "image. Highlight the Preview documents view displaying the formatted CV, cover "
                        "letter, and STAR interview cards, along with Print to PDF, Download editable Word "
                        "or Export to Google Docs, and Share Code backup. "
                        "End cleanly on a calm full-screen view. Soft concluding chime, no dialogue."
                    ),
                },
            ],
            "response_format": {
                "type": "video",
                "delivery": "uri",
                "aspect_ratio": "16:9",
                "resolution": resolution,
                "duration": "10s",
            },
        },
    ]


def build_tts_spec() -> dict:
    """Construct the Gemini 3.8 Flash TTS narration request payload."""
    return {
        "model": TTS_MODEL,
        "api_version": "v1beta",
        "input": [
            {
                "type": "user_input",
                "content": [
                    {
                        "type": "text",
                        "text": NARRATION_TRANSCRIPT,
                        "annotations": [
                            {
                                "type": "speech_metadata",
                                "style": "warm, clear, and instructional",
                            }
                        ],
                    }
                ],
            }
        ],
        "generation_config": {
            "speech_config": [{"voice": "Kore"}],
        },
    }


def wire_mp4_into_index_html() -> bool:
    """Insert /media/careerbud-intro.mp4 as the primary <source> in index.html."""
    index_path = REPO_ROOT / "index.html"
    content = index_path.read_text(encoding="utf-8")
    mp4_source = '<source src="/media/careerbud-intro.mp4" type="video/mp4">'
    if mp4_source in content:
        return False
    webm_source = '<source src="/media/careerbud-intro.webm" type="video/webm">'
    if webm_source not in content:
        raise RuntimeError("Could not find <source src=\"/media/careerbud-intro.webm\"> in index.html")
    content = content.replace(webm_source, f"{mp4_source}\n      {webm_source}", 1)
    index_path.write_text(content, encoding="utf-8")
    return True


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Generate CareerBud's 30s step-by-step intro video and optional TTS narration via the Gemini API."
    )
    parser.add_argument("--resolution", choices=("720p", "1080p"), default="720p", help="Video resolution (default: 720p)")
    parser.add_argument("--timeout", type=int, default=600, help="HTTP timeout in seconds per API turn (default: 600)")
    parser.add_argument("--with-narration", action="store_true", help="Also generate narration audio with gemini-3.8-flash-tts")
    parser.add_argument("--wire-html", action="store_true", help="Add /media/careerbud-intro.mp4 source into index.html after generation")
    parser.add_argument("--dry-run", action="store_true", help="Validate keyframes and print redacted request specs without calling the API")
    args = parser.parse_args()

    try:
        keyframes = validate_keyframes()
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    if args.dry_run:
        placeholder_uris = {
            p.name: (f"https://generativelanguage.googleapis.com/files/{p.stem}", "image/png")
            for p in keyframes
        }
        turns = build_turn_specs(placeholder_uris, args.resolution)
        preview = {
            "keyframes_verified": [str(p.relative_to(REPO_ROOT)) for p in keyframes],
            "video_turns": turns,
        }
        if args.with_narration:
            preview["narration_tts"] = build_tts_spec()
        print(json.dumps(preview, indent=2))
        return 0

    if not os.environ.get("GEMINI_API_KEY"):
        print(
            "Error: GEMINI_API_KEY is not set. Export GEMINI_API_KEY and re-run, or pass --dry-run to preview.",
            file=sys.stderr,
        )
        return 1

    try:
        client = genai.Client(http_options=types.HttpOptions(timeout=args.timeout * 1000))
        uploaded_uris: dict[str, tuple[str, str]] = {}
        for frame in keyframes:
            print(f"Uploading keyframe {frame.name}...")
            uploaded_uris[frame.name] = upload_and_wait(client, frame)

        turns = build_turn_specs(uploaded_uris, args.resolution)
        prev_id = None
        last_interaction = None
        for turn in turns:
            print(f"Running turn {turn['turn']}/3: {turn['label']}...")
            kwargs = {
                "model": turn["model"],
                "input": turn["input"],
                "response_format": turn["response_format"],
            }
            if prev_id:
                kwargs["previous_interaction_id"] = prev_id
            last_interaction = client.interactions.create(**kwargs)
            prev_id = last_interaction.id
            print(f"  Completed turn {turn['turn']} (interaction={prev_id})")

        output_video = getattr(last_interaction, "output_video", None)
        if not output_video or not getattr(output_video, "uri", None):
            raise RuntimeError("No output_video URI returned by gemini-omni-1.2-flash.")

        out_mp4 = MEDIA_DIR / "careerbud-intro.mp4"
        video_bytes = client.files.download(file=output_video.uri)
        out_mp4.write_bytes(video_bytes)
        print(f"Saved Gemini video to {out_mp4}")

        if args.with_narration:
            tts_client = genai.Client(
                http_options=types.HttpOptions(api_version="v1beta", timeout=args.timeout * 1000)
            )
            tts_spec = build_tts_spec()
            print("Generating voiceover narration with gemini-3.8-flash-tts...")
            tts_res = tts_client.interactions.create(
                model=tts_spec["model"],
                input=tts_spec["input"],
                generation_config=tts_spec["generation_config"],
            )
            output_audio = getattr(tts_res, "output_audio", None)
            if not output_audio or not getattr(output_audio, "data", None):
                raise RuntimeError("No output_audio returned by gemini-3.8-flash-tts.")
            out_wav = MEDIA_DIR / "careerbud-intro-narration.wav"
            out_wav.write_bytes(base64.b64decode(output_audio.data))
            print(f"Saved narration audio to {out_wav}")

        if args.wire_html:
            if wire_mp4_into_index_html():
                print("Added /media/careerbud-intro.mp4 source to index.html")
            else:
                print("/media/careerbud-intro.mp4 is already wired in index.html")
    except errors.APIError as exc:
        print(f"Gemini API error: {sanitize_error(exc)}", file=sys.stderr)
        return 1
    except Exception as exc:
        print(f"Error: {sanitize_error(exc)}", file=sys.stderr)
        return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
