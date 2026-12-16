#!/usr/bin/env python3
"""
Nifty local multimodal embedding worker powered by Google EmbeddingGemma 2.
Communicates via newline-delimited JSON on stdin/stdout (no open ports).

Loads only the text (270M) + vision (170M) encoders (~440M total, skipping the
300M audio encoder) into a single shared 768-d L2-normalized vector space.
"""

import json
import math
import os
import sys
import traceback
from pathlib import Path

os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")

import torch
from PIL import Image
from sentence_transformers import SentenceTransformer

MODEL_ID = os.environ.get("NIFTY_EMBED_MODEL", "google/embeddinggemma-2")
EMBED_DIM = 768
MAX_IMAGE_EDGE = 1024


def emit(payload: dict) -> None:
    sys.stdout.write(json.dumps(payload, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def load_image_for_embedding(image_path: str) -> Image.Image:
    with Image.open(image_path) as im:
        rgb = im.convert("RGB")
        w, h = rgb.size
        # For super tall web screenshots (ratio > 2.2), crop the top hero + upper fold
        # so the vision encoder sees crisp UI details rather than a thin vertical sliver.
        if h > w * 2.2:
            crop_h = int(w * 2.0)
            rgb = rgb.crop((0, 0, w, min(h, crop_h)))
            w, h = rgb.size
        if max(w, h) > MAX_IMAGE_EDGE:
            rgb.thumbnail((MAX_IMAGE_EDGE, MAX_IMAGE_EDGE), Image.Resampling.LANCZOS)
        return rgb.copy()


def is_valid_vector(vec: list[float]) -> bool:
    if not vec or len(vec) != EMBED_DIM:
        return False
    return all(math.isfinite(x) for x in vec)


def load_model() -> tuple[SentenceTransformer, str, str]:
    if torch.backends.mps.is_available():
        device = "mps"
        # Try bfloat16 first (half RAM, native on Apple Silicon); verify zero NaNs, else float32.
        for dtype_name, dtype in (("bfloat16", torch.bfloat16), ("float32", torch.float32)):
            try:
                model = SentenceTransformer(
                    MODEL_ID,
                    device=device,
                    model_kwargs={"dtype": dtype},
                    config_kwargs={"audio_config": None},
                )
                probe = model.encode(
                    "minimal dark interface",
                    prompt_name="SearchQuery",
                    normalize_embeddings=True,
                    show_progress_bar=False,
                ).tolist()
                if is_valid_vector(probe):
                    return model, device, dtype_name
            except Exception:
                continue

    model = SentenceTransformer(
        MODEL_ID,
        device="cpu",
        model_kwargs={"dtype": torch.float32},
        config_kwargs={"audio_config": None},
    )
    return model, "cpu", "float32"


def encode_query(model: SentenceTransformer, text: str) -> list[float]:
    vec = model.encode(
        text.strip(),
        prompt_name="SearchQuery",
        normalize_embeddings=True,
        show_progress_bar=False,
    )
    out = [float(x) for x in vec.tolist()]
    if not is_valid_vector(out):
        raise ValueError("EmbeddingGemma 2 returned non-finite query vector")
    return out


def encode_item(model: SentenceTransformer, image_path: str | None, text: str | None) -> list[float]:
    clean_text = (text or "").strip()
    pil_img = None
    if image_path and Path(image_path).exists():
        pil_img = load_image_for_embedding(image_path)

    if pil_img is not None and clean_text:
        payload = {
            "text": f"<|image|> {clean_text}",
            "image": pil_img,
        }
        vec = model.encode(
            payload,
            normalize_embeddings=True,
            show_progress_bar=False,
        )
    elif pil_img is not None:
        vec = model.encode(
            pil_img,
            normalize_embeddings=True,
            show_progress_bar=False,
        )
    elif clean_text:
        vec = model.encode(
            clean_text,
            prompt_name="Document",
            normalize_embeddings=True,
            show_progress_bar=False,
        )
    else:
        raise ValueError("Nothing to embed: neither image_path nor text was provided")

    out = [float(x) for x in vec.tolist()]
    if not is_valid_vector(out):
        raise ValueError("EmbeddingGemma 2 returned non-finite item vector")
    return out


def main() -> None:
    try:
        model, device, dtype_name = load_model()
        emit({
            "event": "ready",
            "model": MODEL_ID,
            "device": device,
            "dtype": dtype_name,
            "dim": EMBED_DIM,
        })
    except Exception as exc:
        emit({
            "event": "error",
            "error": f"Failed loading {MODEL_ID}: {exc}",
            "trace": traceback.format_exc(),
        })
        sys.exit(1)

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            cmd = req.get("cmd")

            if cmd == "ping":
                emit({
                    "id": req_id,
                    "ok": True,
                    "model": MODEL_ID,
                    "device": device,
                    "dtype": dtype_name,
                    "dim": EMBED_DIM,
                })
            elif cmd == "embed_query":
                vec = encode_query(model, req.get("text", ""))
                emit({"id": req_id, "ok": True, "vector": vec})
            elif cmd == "embed_item":
                vec = encode_item(model, req.get("image_path"), req.get("text"))
                emit({"id": req_id, "ok": True, "vector": vec})
            elif cmd == "shutdown":
                emit({"id": req_id, "ok": True})
                break
            else:
                emit({"id": req_id, "ok": False, "error": f"Unknown command: {cmd}"})
        except Exception as exc:
            emit({"id": req_id, "ok": False, "error": str(exc)})


if __name__ == "__main__":
    main()
