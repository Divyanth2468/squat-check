# Build notes

## Architecture

One Python process (FastAPI) does the whole flow: upload → ffmpeg transcode → MediaPipe pose per frame → repetition detection → plate detection/tracking → rules engine → Gemini wording → JSON. The page is plain HTML/JS and draws the landmarks, plate circle, bar trail, midfoot line and back angle onto a canvas over the native `<video>` element, synchronised by frame index. No annotated video is rendered server-side, so playback is instant and every overlay can be toggled.

The assessment is split on purpose:

1. **Measurements** (`app/analysis.py`): landmarks in pixels with visibility, the chosen side, scale lengths, reps, bar path with an `observed`/`estimated` status per frame. Cached per job.
2. **Skill** (`skill/skill.yaml`): the document's rules, each with quotes and page numbers, whether it is assessable from a side view, which measurement it reads, and thresholds marked `document` or `app_assumption`.
3. **Rules engine** (`app/assessment.py`): one evaluator per measurement; produces findings with rep, rule, pages, time, value, basis and uncertainty. The engine never calls the model.
4. **Wording** (`app/feedback.py`): Gemini writes 3–5 sentences and up to three priorities from the findings; rule ids and pages it cites are validated against the skill; on any failure the template wording is used.

Because measurements are cached, editing the skill and re-assessing takes under a second (the review's "change a rule" case), and a new video needs no code change.

## Model and tool choices

| Need | Choice | Why |
|---|---|---|
| Landmarks | MediaPipe Pose Landmarker (full, float16), CPU | 33 points incl. heels and toes (midfoot), per-point visibility, ~25 ms/frame on a laptop; no GPU, no training |
| Bar | Largest isolated solid disc at shoulder height, in a dark mask (iron/rubber plates) or a saturated-colour mask (bumpers): mask → fill → distance transform → ring-isolation test; OpenCV CSRT between detections; detections that drift from the median plate-to-shoulder offset are demoted to estimates | Hough circles failed on a cluttered gym (see AI_USAGE); the plate is the biggest solid disc in the shoulder region, the distance transform ignores thin rack bars that merge with it, and the ring test rejects the inscribed circle of a shirt or shorts |
| Page | React 19 + Vite + TypeScript, Tailwind v4, shadcn/ui (neutral theme, dark by default), lucide icons; built output committed in `static/` | Same design tokens as the team's admin panel; no Node needed to run the server |
| Reps | Savitzky–Golay smoothed hip height + `scipy.signal.find_peaks` with prominence ≥ 40 % of travel | Robust to jitter; bottom is the peak, dwell is the band within 5 % of the bottom |
| Wording | Gemini 3.5 Flash-Lite with Flash fallback, JSON schema output | Free tier; grounded by prompt and validated by code |
| Serving | FastAPI + uvicorn; Dockerfile verified end to end in a container | The plan was a free Hugging Face Docker Space; Docker Spaces turned out to need a paid PRO plan (HTTP 402 on create), so the submission is a reproducible local launch, as the brief allows |
| Build | Claude Code (Claude Opus/Fable) in the terminal | Drafted every module; I inspected the output images and verdicts |

## Time spent

About **3 h 15 min** in total, against the 4–6 hour box. The agent session's own clock covers 1 h 18 min from the first file to the last push; the rest was reading the brief and the reference, planning and correcting the plan, reviewing the agent's output, testing the page by hand and writing these notes.

| Clock (5 Dec 2026) | What happened |
|---|---|
| before 11:35 | Read the brief and the reference PDF; plan; corrections to the plan (iPhone HEVC needs a transcode, eye gaze is estimable from head tilt, back angle has no number in the text, HF upload limits) |
| 11:35–11:47 | venv and dependencies, FastAPI skeleton with upload/transcode/status, pose model downloaded, skill.yaml drafted from the reference, common sample downloaded |
| 11:47–12:05 | Pose + rep detection verified on the sample; bar tracker written, found wrong (elbow), replaced; rules engine; Gemini wording with model fallback; plain-HTML page; bad clips (feet cut off, rotated); first commit and push |
| 12:05–12:20 | Docker image: build passed, runtime failed on libEGL, fixed and verified in the container; page redesign (timeline, grouped findings) |
| 12:20–12:46 | Four more clips: coloured plates, shorts/shirt false positives, double-bounce reps, heel-lift rule rewritten twice; React + shadcn/ui page with dark mode, rules × reps matrix, charts, detail sheet |
| 12:46–12:54 | README rewritten for GitHub, Space front-matter moved out, `?job=<id>` result links |

## Costs

- Build: no paid services. Gemini on the free tier, Claude Code under an existing subscription, no hosting (see Serving above).
- Per video (8 s, 236 frames): ~9 s of CPU on an M-series laptop (pose ~6 s, bar ~2 s), expect roughly 2–3× that on the Space. One Gemini call of ~3 k input tokens: free tier, or about US$0.0003 at Flash-Lite list prices. Storage is temporary (the converted MP4, ~1 MB).

## Trade-offs

- **Proxies over precision.** MediaPipe's hip point is the joint centre, not the crease; its knee point is the joint centre, below the top of the patella. Rather than pretend, the depth rule has a "cannot assess" band (hip 0–0.3 foot lengths above knee centre) and says so. The common sample lands in that band on both reps.
- **Side view only.** Six rules the document states cannot be judged from a side view; they are listed as such instead of being dropped silently.
- **Plates must be a solid dark or solid saturated-colour disc.** An empty bar, or a plate that is neither, falls back to a wrist estimate that is labelled `estimated` everywhere.
- **Rules that depend on small landmarks degrade honestly.** Heel lift needs the foot to be at least 40 px long in the video; below that it is "cannot assess" rather than a guess.
- **No annotated video file.** Overlays are drawn live from JSON; a downloadable annotated MP4 would cost an encode per job on a shared CPU.
- **Single worker, in-memory jobs.** Fine for a demo; a queue and object storage would be the first production change.
- **Resolution capped at 960 px** for speed; landmark accuracy was adequate at that size for a full-body side view.

## Known limitations

- Perspective: the plate is nearer the camera than the body, so its centre is displaced in the image; the bar-height rule is marked estimated and "indicative" for this reason.
- Bar-over-midfoot has no tolerance in the document; ours (±25 % of foot length) is an assumption and shown as one. The document also notes light bars may sit forward of midfoot.
- Heel lift uses the heel's own median height in the video as the baseline; a video that starts mid-rep weakens it.
- Head tilt stands in for gaze; glasses, hair or a cap can hide the ear/nose landmarks.
- One person in frame. A spotter close behind the lifter can steal the pose.
- Jobs disappear on restart. No public URL: free Docker hosting with the ~450 MB of RAM a 1080p clip needs was not available without a card or a paid plan at submission time.
- Free-tier Gemini returns 503/429 under load; the app then shows template wording and says so.
- **Known failure:** in a close-up, angled clip where the plates fill the frame and the lifter wears a red shirt, the detector locks onto the shirt as a "coloured plate" and reports it as observed (`docs/evidence/known_failure_shirt_as_plate.png`). The ring-isolation and offset-consistency tests did not catch it because the shirt is disc-like at the shoulder and moves with the shoulder. The clip is kept out of the samples; the fix would be a learned plate detector or a user-confirmed plate click.
- Bar-over-midfoot fails on most real-world clips at the ±0.25 foot-length tolerance. The value is always shown; whether the tolerance is fair is a conversation to have with the document, not something the app decides.
