"""Runtime settings. Values come from the environment, with .env read for local runs."""

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _load_dotenv(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())


_load_dotenv(ROOT / ".env")

DATA_DIR = Path(os.environ.get("DATA_DIR", ROOT / "data")).resolve()
POSE_MODEL_PATH = Path(
    os.environ.get("POSE_MODEL_PATH", ROOT / "models" / "pose_landmarker_full.task")
).resolve()
SKILL_PATH = ROOT / "skill" / "skill.yaml"
STATIC_DIR = ROOT / "static"
SAMPLES_DIR = ROOT / "samples"

GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "")
# Tried in order; free-tier models return 503/429 under load, so a short fallback chain keeps wording available.
GEMINI_MODELS = [m.strip() for m in os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite,gemini-3.5-flash").split(",") if m.strip()]

MAX_UPLOAD_BYTES = 100 * 1024 * 1024
MAX_DURATION_SECONDS = 60
ALLOWED_EXTENSIONS = {".mp4", ".mov", ".m4v", ".webm", ".avi", ".mkv"}

# Analysis runs on a downscaled, constant-frame-rate copy; landmarks are stored
# normalised (0..1) so the overlay works at any display size.
ANALYSIS_MAX_WIDTH = 960
ANALYSIS_FPS = 30

# Shown in the interface so the user knows what the app accepts before uploading.
UPLOAD_REQUIREMENTS = {
    "formats": sorted(ext.lstrip(".") for ext in ALLOWED_EXTENSIONS),
    "max_size_mb": MAX_UPLOAD_BYTES // (1024 * 1024),
    "max_duration_seconds": MAX_DURATION_SECONDS,
    "recording": [
        "Film from the side, camera level with the hips, phone held still.",
        "Keep the whole body and the barbell plate in frame for the entire set.",
        "One person in frame, wearing clothing that shows the hips and knees.",
        "Plain background and good light help the tracker.",
        "Barbell back squats only; one set of one or more repetitions.",
    ],
}
