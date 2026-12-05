# Evidence

## Common sample (YouTube Short `TRvg083BrXY`, 7.9 s, 608×1080, 30 fps)

Tracking: body found in 236/236 frames, left side chosen (lifter faces image-left), plate observed in 236/236 frames, two repetitions (bottoms at 2.10 s and 6.30 s). Images: `evidence/common_rep1_bottom_tracking.png`, `evidence/common_rep2_start_tracking.png`, `evidence/common_hip_trajectory.png`.

| Rule | Rep 1 | Rep 2 | Basis |
|---|---|---|---|
| Depth below parallel (ref p2, p15) | cannot assess: hip 0.19 foot lengths above knee centre, inside the proxy band | cannot assess: 0.21 | observed |
| Bar over midfoot (ref p8, p11) | not met: 0.48 foot lengths forward at 1.87 s | not met: 0.42 at 5.97 s | observed |
| Back angle at bottom ≈ 45° (ref p22) | meets: 59.7° | not met (too vertical): 62.4° | observed |
| Hip drive, no chest-first (ref p22, p35) | meets: −0.7° | meets: −0.3° | observed |
| Knees slightly forward of toes (ref p22) | meets: 0.34 foot lengths | meets: 0.21 | observed |
| Feet flat (ref p22, p24) | meets: 0.08 foot lengths heel rise | meets: 0.06 | observed |
| Eyes down (ref p22, p26) | meets: −13.5° head tilt | meets: −15.6° | observed |
| Bar low on the back (ref p13, p29) | not met: 0.42 torso lengths above shoulder | not met: 0.48 | estimated (perspective) |
| No pause at bottom (ref p32) | meets: 0.33 s | meets: 0.13 s | observed |
| Knees out, stance, toes, rack height, grip, breath | cannot assess from a side view (listed with reasons) | | |

What I verified by eye: the landmarks sit on the joints at both bottoms; the plate circle is on the plate hub throughout and the trail is a near-vertical line that drifts forward at the bottom; the midfoot line passes through the middle of the shoe; the lifter visibly carries the bar high on the traps, so the high-bar finding is right; depth is genuinely borderline at parallel.

## Further clips (YouTube, side view, kept locally in `samples/`)

| Clip | Tracking | Reps | Notes |
|---|---|---|---|
| "Low Bar Squat (side)", 1080p, 26 s, red bumper plates, busy gym with other people | plate observed 779/779 (colour mask), side ratio 0.48 | 10 | Fast reps with partial rises between some bottoms; the merge rule keeps them separate because the hips come most of the way up. Bar forward of midfoot and high-bar position flagged on most reps; depth mixed. |
| "High Bar Squat (side)", 1080p, 25 s, red bumper plates | plate observed 761/761, side ratio 0.27 | 7 | Deep squats; high-bar flagged as the document's low-bar rule expects; heel lift 0.16–0.29 foot lengths on several reps (borderline against the 0.15 assumption, shown as such). |
| "Low-Bar Squat (Side View) good/bad/good/bad", 1080×1920, 17 s, **empty bar** | no plate → wrist estimate, labelled estimated | 4 | The clip's own labels alternate good/bad reps; the app flags the "bad" reps (2 and 4) for bar drift, back angle and knee travel, and passes most rules on 1 and 3. Paused reps fail "no stop at the bottom". |
| "Back Squat Side View", 640×480, 21 s, yellow plates, lifter small (foot 30 px) | plate observed 444/617, side ratio 0.52 | 3 | Heel lift reported as "cannot assess" because the foot is too small to resolve; bar and depth rules still run. |

A fifth clip (a close-up, angled back squat with plates filling the frame) is excluded: the detector mistakes the lifter's red shirt for a plate (`evidence/known_failure_shirt_as_plate.png`, and BUILD_NOTES "Known limitations").

## Unsuitable recordings

1. **Feet cut off** (`samples/bad_feet_cut_off.mp4`, the sample cropped to the top 62 %): body tracked in 14/236 frames, no repetition recognised. Result: blocked with "The body was tracked in only 14 of 236 frames … keep the whole body, head to feet, in frame"; no rep findings; Gemini summary restates the reason. Image: `evidence/bad_feet_cut_off_frame0.png`.
2. **Rotated 90°** (`samples/bad_rotated.mp4`): tracking "succeeds" and even finds three hip peaks, but the upright check fails (shoulders above hips in 0 % of frames). Result: blocked with the rotation message and zero reps reported.
3. **Synthetic test pattern** (`scripts/smoke_test.py` default): "No person was found in the video."

## Source grounding

Every finding carries the quotes it rests on (shown in the page under each finding) and the page numbers. The 15 thresholds that are not in the document are listed under "App assumptions in use" with their notes; the two document numbers used are 45° (ref p22) and the parallel definition (ref p2).

## Re-assessment with a changed rule

Raising `bar_over_midfoot.meets_if_abs_offset_at_most` from 0.25 to 0.5 in the skill editor and re-assessing turns both bar-over-midfoot findings to "meets" in under a second, without re-tracking; an invalid skill returns HTTP 400 with the parse error.
