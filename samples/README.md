# Sample clips

The video files are not in the repository (they are other people's YouTube videos). `scripts/fetch_samples.sh` downloads them with `yt-dlp` and derives the two deliberately bad clips with `ffmpeg`; clips in this folder then appear as one-click "try a sample" buttons in the page.

| File | Source | What it exercises |
|---|---|---|
| `common_sample.mp4` | the assignment's common sample, https://youtube.com/shorts/TRvg083BrXY | 2 reps, dark plate, high-bar, borderline depth |
| `bad_feet_cut_off.mp4` | top 62 % of the common sample | body tracked in 14/236 frames → blocked with a framing message |
| `bad_rotated.mp4` | the common sample rotated 90° | upright check fails → blocked with a rotation message |
| `lowbar_side_26s.mp4` | https://www.youtube.com/watch?v=z8gpuP7E1Lw | red bumper plates, busy gym, 10 fast reps |
| `highbar_side_25s.mp4` | https://www.youtube.com/watch?v=2IcqTqwum60 | red bumpers, deep high-bar squats, 7 reps |
| `lowbar_good_bad_reps_17s.mp4` | https://www.youtube.com/watch?v=rInizqBudBA | empty bar (wrist estimate), labelled good/bad reps |
| `backsquat_side_21s.mp4` | https://www.youtube.com/watch?v=LpnCDCaMsFU | 640×480, small lifter: heel rule declines, bar still found |

A fifth downloaded clip (https://www.youtube.com/watch?v=AYvFsfKywLI, close-up and angled) is deliberately not fetched: the detector mistakes the lifter's red shirt for a plate; see `docs/BUILD_NOTES.md` "Known limitations".
