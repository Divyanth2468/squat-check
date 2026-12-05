---
title: Squat Check
emoji: 🏋️
colorFrom: blue
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
---

# Squat Check

Upload a side-view video of barbell squats; the app tracks the body and the bar, finds each repetition, and assesses every rep against rules taken from the reference document ("The Squat", reference pages 1–35), with the evidence drawn on the video.

- **Verdicts are computed in code** from measurements and the rules in [`skill/skill.yaml`](skill/skill.yaml). The language model only words the summary and is restricted to citing rules that exist.
- **Every finding** names the rep, the rule, its reference pages, the frame/time, the measured value, whether that value was observed or estimated, and the uncertainty.
- **What cannot be judged from a side view** (knees out, stance width, toe angle, rack height, grip, breathing) is listed as "cannot assess" with the reason, not guessed.
- **Thresholds the document does not give** are marked `app_assumption` in the skill and shown in the interface.

Submission documents: [`docs/BUILD_NOTES.md`](docs/BUILD_NOTES.md) (architecture, time, cost, trade-offs, limitations), [`docs/AI_USAGE.md`](docs/AI_USAGE.md), [`docs/EVIDENCE.md`](docs/EVIDENCE.md).

## Run locally

Requirements: Python 3.11 or 3.12, `ffmpeg` and `ffprobe` on the PATH.

```bash
python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt
scripts/download_models.sh                    # MediaPipe pose model (9 MB) into models/
cp .env.example .env                          # add GEMINI_API_KEY for Gemini wording; optional
.venv/bin/uvicorn app.main:app --port 8000    # open http://localhost:8000
```

Or with Docker (what Hugging Face Spaces runs):

```bash
docker build -t squat-check . && docker run -p 7860:7860 -e GEMINI_API_KEY=... squat-check
```

Environment variables (names only; see `.env.example`):

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Google AI Studio key for the wording step. Empty = template wording. |
| `GEMINI_MODEL` | Comma-separated model fallback chain (default `gemini-3.5-flash-lite,gemini-3.5-flash`). |
| `DATA_DIR` | Where uploads, converted videos and results are written. |
| `POSE_MODEL_PATH` | Path to `pose_landmarker_full.task`. |

Clips placed in `samples/` (not in the repository) appear as one-click "try a sample" buttons.

### Frontend

The page is a React app (Vite, TypeScript, Tailwind v4, [shadcn/ui](https://ui.shadcn.com) components, dark mode by default). The built files are committed in `static/`, so running the server needs no Node. To change the page:

```bash
cd frontend && npm install
npm run dev      # http://localhost:5173, proxies /api to the server on :8765
npm run build    # writes ../static, which FastAPI serves
```

## How it works

```
upload (≤100 MB, ≤60 s) ─▶ ffmpeg: H.264 MP4, ≤960 px wide, 30 fps
   ─▶ MediaPipe Pose per frame (33 landmarks, visibility scores)
   ─▶ side selection, scale (torso / thigh / foot length), upright + side-view checks
   ─▶ reps from the smoothed hip trajectory (bottom = hip lowest; start/end at 15 % of travel)
   ─▶ bar: largest isolated solid disc (dark or coloured) at shoulder height = the plate, + CSRT tracker between
        detections; detections that stray from the usual plate-to-shoulder offset are demoted to estimates;
        wrist estimate if the plate is never found or found too rarely (reported as such)
   ─▶ rules engine: skill.yaml × measurements → findings per rep per rule
   ─▶ Gemini words the summary (or templates) ─▶ page draws overlays on the video from the stored landmarks
```

Code map: `app/main.py` (API + static), `app/pipeline.py`, `app/video.py` (ffmpeg), `app/pose.py`, `app/reps.py`, `app/bar.py`, `app/analysis.py`, `app/assessment.py` (rules engine), `app/feedback.py` (Gemini), `skill/skill.yaml`, `frontend/` (React source) → `static/` (built page), `scripts/analyze_video.py` (offline tracking with debug images), `scripts/smoke_test.py`.

### API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/requirements` | formats, limits and filming guidance shown in the UI |
| `POST` | `/api/upload` | multipart `file`; returns `{job_id}` |
| `GET` | `/api/jobs/{id}` | stage, progress, message, error |
| `GET` | `/api/jobs/{id}/video` | converted MP4 |
| `GET` | `/api/jobs/{id}/measurements` | per-frame landmarks, bar path, reps |
| `GET` | `/api/jobs/{id}/result` | findings, summary, assumptions, warnings |
| `POST` | `/api/jobs/{id}/reassess` | `{skill_text}`: re-run the rules engine with an edited skill; tracking is reused |
| `GET` | `/api/skill` | the saved skill text |

Jobs live in memory for the life of the process (single worker, intentionally: CPU-bound on a 2-core free tier).

## Testing

```bash
.venv/bin/python scripts/smoke_test.py samples/common_sample.mp4     # starts a server, uploads, polls, prints the result
.venv/bin/python scripts/analyze_video.py samples/common_sample.mp4 data/debug   # tracking only, with annotated frames and a hip plot
```
