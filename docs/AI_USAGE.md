# How I used AI

Tooling: Claude Code in the terminal (Claude, Opus/Fable models) for the whole build, Gemini inside the product for wording.

## What I delegated

- Reading the 35-page reference and drafting `skill/skill.yaml`: one entry per rule with quotes, page numbers, whether it is assessable from a side view, the measurement that tests it and the thresholds, each marked as from the document or as our assumption.
- Every module: ffmpeg wrapper, job store, MediaPipe tracking, rep detection, plate detection and tracking, the rules engine, the Gemini wording step, the page and its canvas overlay, the smoke test and the offline debug script.
- Writing these notes (reviewed and edited by me).

## What I inspected

- Every page citation in the skill against the PDF text (the reference is pages 4–38 of the combined file, cited as 1–35).
- Annotated bottom/start frames for each rep and the hip-trajectory plot from `scripts/analyze_video.py`, on the common sample and on two deliberately bad clips (feet cut off, rotated).
- The findings for the common sample against what I can see: two reps, high-bar position, bar forward of midfoot at the bottom, back near 60° at the bottom, head down, heels flat, borderline depth. The verdicts match the video; the depth band is honest rather than flattering.
- The rules engine is the only thing that produces a verdict; I checked that the Gemini prompt receives findings only and that cited rule ids are validated in code.

## Mistakes I caught and corrected

1. **The bar tracker reported "observed" in 236 of 236 frames while following the wrong object.** The first version used Hough circles and picked the circle closest to the shoulder; on the cluttered gym background it locked onto the lifter's elbow/upper arm and the CSRT tracker faithfully followed it. Nothing in the numbers looked wrong — the warning said the plate was tracked in every frame. Rendering the bottom frame showed the circle on the arm. I replaced the detector with a dark-mask → fill → distance-transform approach that finds the largest solid disc near the shoulder (thin rack bars that merge with the plate have small distance values, so they do not win), re-ran, and the circle sat on the plate hub in every frame. The rejected and accepted detections are in `docs/evidence/`.
2. **An inverted uncertainty argument in the skill.** The first draft said both landmark proxies for depth push the result towards "deeper", so a small positive margin would guard against false passes. That is wrong for the knee: the landmark is the joint centre, which is *below* the top of the patella, so a hip landmark slightly above it can still be below parallel by the document's definition. The margin would have failed genuine squats. The rule now has a clearly-meets threshold, a clearly-fails threshold and a "cannot assess" band between, with the reasoning in the skill text.
3. **A rotated video was reported as three repetitions.** Hip "height" in a sideways frame measured forward/back travel and found three peaks. An upright check (shoulder above hip in ≥80 % of tracked frames) now blocks assessment with a clear message, and blocked videos report zero reps so the wording step cannot describe them.
4. **"Observed" bar on the lifter's shorts, then on a shirt.** With more sample clips the dark-disc detector found a pair of black shorts (a solid dark blob at the hips) and, after adding a colour mask for bumper plates, a red shirt. Both were reported as *observed*. Fixes: the disc must sit at shoulder height, must be isolated (the ring around it mostly empty in the same mask), must keep a steady offset from the shoulder, and must be seen in at least a quarter of the frames; otherwise the bar falls back to a wrist estimate and says so. One close-up clip still fools it and is documented as a known failure rather than hidden.
5. **A heel-lift rule that failed almost every real-world rep.** The first version compared the single highest heel frame in a rep against the video-wide median, so one mistracked frame or a walk-out at the start made every rep "not flat". It now compares short-window medians (standing frames beside the rep vs. the frames around the bottom) and refuses to judge when the foot is under 40 px in the video.
6. Smaller: the default Gemini model name in the first draft (`gemini-2.0-flash`) no longer exists for this key; a fallback chain was added and the available models checked. A rep detector that counted a double-bounce as two reps now merges bottoms unless the hips come most of the way back up between them.

## Prompts and traces

Selected prompts to Claude Code, paraphrased: "check these [assignment PDF, careers page] and tell me the requirements"; "give me a plan to build this in 4–6 hours, free hosting, tools, whether this is ML movement tracking"; "check the plan is accurate, then plan execution"; approvals for the folder, Gemini free tier, plain HTML/JS, downloading the common sample. The agent then built module by module, ran each on the sample, and showed me the images and verdicts before moving on.
