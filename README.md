# Squat Check

Upload a side-view video of barbell squats. The app tracks the body and the bar, finds every repetition, and checks each one against the rules of the reference document ("The Squat", reference pages 1–35), showing the evidence on your video.

**What you get back, per rep and per rule**

| Field | Example |
|---|---|
| Rule and where it comes from | *Depth below parallel* — ref p2, p15 |
| Verdict | Good · Needs work · Can't tell |
| Evidence | 2.10 s, hip 0.19 foot lengths above the knee landmark, *observed* |
| Feedback | grounded in the document's own words, with page numbers |

**Why the verdicts can be trusted**

- Verdicts are computed in code from measurements and [`skill/skill.yaml`](skill/skill.yaml). Gemini only words the summary and may cite only rules that exist.
- Every number says whether it was *observed* (confident landmarks) or *estimated* (a proxy or low-confidence point).
- Rules a side view cannot settle (knees out, stance width, toe angle, rack height, grip, breathing) are reported as *can't tell*, with the reason.
- Thresholds the document does not give are tagged `app_assumption` and listed in the page; the document's own numbers are tagged `document`.

Submission documents: [Build notes](docs/BUILD_NOTES.md) · [How AI was used](docs/AI_USAGE.md) · [Evidence](docs/EVIDENCE.md).

---

## Run it

Needs Python 3.11 or 3.12 and `ffmpeg`/`ffprobe` on the PATH (`brew install ffmpeg`).

```bash
git clone https://github.com/Divyanth2468/squat-check && cd squat-check
python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt
scripts/download_models.sh            # MediaPipe pose model (9 MB) → models/
cp .env.example .env                  # optional: add GEMINI_API_KEY for Gemini wording
.venv/bin/uvicorn app.main:app --port 8000
```

Open http://localhost:8000 and drop a video. For one-click "try a sample" buttons, fetch the clips listed in [`samples/README.md`](samples/README.md) (the common sample, four more side-view sets and two deliberately bad clips):

```bash
.venv/bin/pip install yt-dlp && scripts/fetch_samples.sh
```

With Docker (this is what Hugging Face Spaces runs):

```bash
docker build -t squat-check . && docker run -p 7860:7860 -e GEMINI_API_KEY=... squat-check
```

### Configuration

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | empty | Google AI Studio key. Empty → template wording, verdicts unchanged. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite,gemini-3.5-flash` | Comma-separated fallback chain. |
| `DATA_DIR` | `./data` | Uploads, converted videos and results. |
| `POSE_MODEL_PATH` | `./models/pose_landmarker_full.task` | MediaPipe model file. |

Limits shown in the page: MP4/MOV/M4V/WEBM/AVI/MKV, 100 MB, 60 s, one set, filmed from the side with the whole body and the plate in frame.

---

## How it works

```
upload ──▶ ffmpeg: H.264 MP4, ≤960 px wide, 30 fps
       ──▶ MediaPipe Pose on every frame (33 landmarks + visibility)
       ──▶ pick the camera-facing side; torso / thigh / foot lengths; upright and side-view checks
       ──▶ repetitions from the smoothed hip height (bottom = lowest point; double bounces merge)
       ──▶ bar = largest isolated solid disc (dark or coloured plate) at shoulder height,
            CSRT tracker between detections, wrist estimate if the plate is never found
       ──▶ rules engine: skill.yaml × measurements → one finding per rep per rule
       ──▶ Gemini (or templates) words the summary
       ──▶ the page draws landmarks, plate, bar trail and midfoot line over the video
```

Editing a rule in the page and re-assessing reuses the cached tracking, so it takes about a second.

### Code map

| Path | What it is |
|---|---|
| `app/main.py` | FastAPI routes and static serving |
| `app/pipeline.py` | upload → tracking → assessment → wording, on one worker thread |
| `app/video.py` | ffprobe / ffmpeg wrappers |
| `app/pose.py` · `app/reps.py` · `app/bar.py` · `app/analysis.py` | landmarks, repetition detection, plate tracking, the measurement record |
| `app/assessment.py` | the rules engine (one evaluator per measurement) |
| `app/feedback.py` | Gemini wording with validation and template fallback |
| `skill/skill.yaml` | the rules: quotes, pages, assessability, thresholds |
| `frontend/` → `static/` | React page (source → committed build) |
| `scripts/analyze_video.py` · `scripts/smoke_test.py` | offline tracking with debug frames; end-to-end API test |

### API

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/upload` | multipart `file` → `{job_id}` |
| `GET` | `/api/jobs/{id}` | stage, progress, message, error |
| `GET` | `/api/jobs/{id}/video` | converted MP4 |
| `GET` | `/api/jobs/{id}/measurements` | per-frame landmarks, bar path, reps |
| `GET` | `/api/jobs/{id}/result` | findings, summary, assumptions, warnings |
| `POST` | `/api/jobs/{id}/reassess` | `{skill_text}` → re-run the rules with an edited skill |
| `GET` | `/api/skill` · `/api/requirements` · `/api/samples` | the saved skill; limits and filming tips; local sample clips |

Jobs are kept in memory for the life of the process; a result can be reopened at `/?job=<id>` while the server runs.

---

## Develop

**Frontend** (React 19, Vite, TypeScript, Tailwind v4, shadcn/ui; dark mode by default). The built page is committed in `static/`, so the server needs no Node; rebuild after changing `frontend/`:

```bash
cd frontend && npm install
npm run dev     # http://localhost:5173, proxies /api to the server on :8765
npm run build   # writes ../static
```

**Checks**

```bash
.venv/bin/python scripts/smoke_test.py samples/common_sample.mp4        # starts a server, uploads, polls, prints the result
.venv/bin/python scripts/analyze_video.py samples/common_sample.mp4 data/debug   # tracking only: annotated frames + hip plot
```

## Hosting

There is no public deployment: the plan was a free Hugging Face Docker Space, but Docker Spaces now require a paid PRO plan (the create call returns HTTP 402), and the other free tiers either lack the ~450 MB of RAM a 1080p clip needs or ask for a card. The local launch above is reproducible in five commands, and the Docker image runs the full flow (verified on the common sample inside the container).

If a Space becomes available: the front-matter lives in [`deploy/README.hf.md`](deploy/README.hf.md), and after `hf auth login`, `.venv/bin/python scripts/deploy_hf.py <user>/<space> --secret GEMINI_API_KEY=...` creates the Space and uploads the working tree with that README swapped in.
