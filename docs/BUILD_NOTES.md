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
| Bar | Largest solid dark disc near the shoulder (HSV dark mask → fill → distance transform), then OpenCV CSRT between detections | Hough circles failed on a cluttered gym (see AI_USAGE); the plate is the biggest solid disc in the shoulder region, and the distance transform ignores thin rack bars that merge with it |
| Reps | Savitzky–Golay smoothed hip height + `scipy.signal.find_peaks` with prominence ≥ 40 % of travel | Robust to jitter; bottom is the peak, dwell is the band within 5 % of the bottom |
| Wording | Gemini 3.5 Flash-Lite with Flash fallback, JSON schema output | Free tier; grounded by prompt and validated by code |
| Serving | FastAPI + uvicorn, Docker on Hugging Face Spaces (free, 2 vCPU/16 GB) | Enough CPU for pose tracking; public URL |
| Build | Claude Code (Claude Opus/Fable) in the terminal | Drafted every module; I inspected the output images and verdicts |

## Time spent

Approximately **[fill in — the session log shows about 1 h 15 min of building after ~30 min of reading the brief and planning]**, against the 4–6 hour box.

## Costs

- Build: no paid services. Gemini on the free tier, Hugging Face Spaces free tier, Claude Code under an existing subscription.
- Per video (8 s, 236 frames): ~9 s of CPU on an M-series laptop (pose ~6 s, bar ~2 s), expect roughly 2–3× that on the Space. One Gemini call of ~3 k input tokens: free tier, or about US$0.0003 at Flash-Lite list prices. Storage is temporary (the converted MP4, ~1 MB).

## Trade-offs

- **Proxies over precision.** MediaPipe's hip point is the joint centre, not the crease; its knee point is the joint centre, below the top of the patella. Rather than pretend, the depth rule has a "cannot assess" band (hip 0–0.3 foot lengths above knee centre) and says so. The common sample lands in that band on both reps.
- **Side view only.** Six rules the document states cannot be judged from a side view; they are listed as such instead of being dropped silently.
- **Dark plates only.** The detector looks for a solid dark disc. Coloured bumper plates fall back to a wrist estimate that is labelled `estimated` everywhere.
- **No annotated video file.** Overlays are drawn live from JSON; a downloadable annotated MP4 would cost an encode per job on a shared CPU.
- **Single worker, in-memory jobs.** Fine for a demo; a queue and object storage would be the first production change.
- **Resolution capped at 960 px** for speed; landmark accuracy was adequate at that size for a full-body side view.

## Known limitations

- Perspective: the plate is nearer the camera than the body, so its centre is displaced in the image; the bar-height rule is marked estimated and "indicative" for this reason.
- Bar-over-midfoot has no tolerance in the document; ours (±25 % of foot length) is an assumption and shown as one. The document also notes light bars may sit forward of midfoot.
- Heel lift uses the heel's own median height in the video as the baseline; a video that starts mid-rep weakens it.
- Head tilt stands in for gaze; glasses, hair or a cap can hide the ear/nose landmarks.
- One person in frame. A spotter close behind the lifter can steal the pose.
- Jobs disappear on restart; free Spaces sleep when idle (first request after sleep is slow).
- Free-tier Gemini returns 503/429 under load; the app then shows template wording and says so.
