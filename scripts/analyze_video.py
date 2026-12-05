"""Runs tracking on a video file and writes debug output for inspection.

Usage: .venv/bin/python scripts/analyze_video.py <video> <out_dir>
Writes: video.mp4 (converted), measurements.json, hip_trajectory.png,
        rep<N>_bottom.png (annotated bottom frame per rep), rep<N>_start.png
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cv2  # noqa: E402
import matplotlib  # noqa: E402

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

from app import analysis, config  # noqa: E402
from app.video import probe, transcode  # noqa: E402

SKELETON = [("shoulder", "hip"), ("hip", "knee"), ("knee", "ankle"), ("ankle", "heel"), ("heel", "toe"), ("ankle", "toe"), ("ear", "shoulder"), ("ear", "nose")]


def draw(frame, m, i):
    lm = m["landmarks"]
    for a, b in SKELETON:
        pa, pb = lm[a][i], lm[b][i]
        if pa and pb:
            cv2.line(frame, (int(pa[0]), int(pa[1])), (int(pb[0]), int(pb[1])), (0, 255, 0), 2)
    for name, pts in lm.items():
        pt = pts[i]
        if pt:
            colour = (0, 255, 0) if pt[2] >= 0.7 else (0, 165, 255)
            cv2.circle(frame, (int(pt[0]), int(pt[1])), 5, colour, -1)
            cv2.putText(frame, name, (int(pt[0]) + 6, int(pt[1]) - 4), cv2.FONT_HERSHEY_SIMPLEX, 0.4, colour, 1)
    heel, toe = lm["heel"][i], lm["toe"][i]
    if heel and toe:
        mx = int((heel[0] + toe[0]) / 2)
        cv2.line(frame, (mx, 0), (mx, frame.shape[0]), (255, 0, 255), 1)
    path = [p for p in m["bar"]["points"][: i + 1] if p]
    for p, q in zip(path, path[1:]):
        cv2.line(frame, (int(p[0]), int(p[1])), (int(q[0]), int(q[1])), (0, 255, 255), 2)
    bp = m["bar"]["points"][i]
    if bp:
        colour = (0, 255, 255) if bp[2] == "observed" else (0, 165, 255)
        cv2.circle(frame, (int(bp[0]), int(bp[1])), 8, colour, 2)
        cv2.putText(frame, f"bar ({bp[2]})", (int(bp[0]) + 10, int(bp[1])), cv2.FONT_HERSHEY_SIMPLEX, 0.5, colour, 1)
    return frame


def main() -> None:
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    video = out / "video.mp4"
    transcode(src, video, config.ANALYSIS_MAX_WIDTH, config.ANALYSIS_FPS)
    info = probe(video).as_dict()
    started = time.time()
    m = analysis.analyze(video, info, lambda f, msg: print(f"{f:5.0%} {msg}"))
    print(f"tracking took {time.time() - started:.1f}s for {m['video']['frame_count']} frames")
    (out / "measurements.json").write_text(json.dumps(m))
    print("side:", m["side"], "facing:", m["facing"], "scale:", m["scale"])
    print("bar:", m["bar"]["method"], m["bar"]["observed_frames"])
    print("reps:", json.dumps(m["reps"], indent=1))
    print("warnings:", m["warnings"])

    fps = m["video"]["fps"]
    t = [i / fps for i in range(len(m["hip_y_smoothed"]))]
    plt.figure(figsize=(12, 4))
    plt.plot(t, m["hip_y_smoothed"], label="hip y (px, down = larger)")
    for r in m["reps"]:
        plt.axvspan(r["start_t"], r["end_t"], alpha=0.15)
        plt.axvline(r["bottom_t"], color="red", alpha=0.6)
    if m["standing_hip_y"] is not None:
        plt.axhline(m["standing_hip_y"], color="grey", linestyle="--", label="standing")
    plt.gca().invert_yaxis()
    plt.legend()
    plt.tight_layout()
    plt.savefig(out / "hip_trajectory.png", dpi=100)

    cap = cv2.VideoCapture(str(video))
    frames_wanted = {}
    for r in m["reps"]:
        frames_wanted[r["bottom_frame"]] = f"rep{r['index']}_bottom.png"
        frames_wanted[r["start_frame"]] = f"rep{r['index']}_start.png"
    if not frames_wanted:
        frames_wanted[0] = "frame0.png"
    i = 0
    while frames_wanted:
        ok, frame = cap.read()
        if not ok:
            break
        if i in frames_wanted:
            cv2.imwrite(str(out / frames_wanted.pop(i)), draw(frame, m, i))
        i += 1
    cap.release()
    print("wrote", sorted(p.name for p in out.iterdir()))


if __name__ == "__main__":
    main()
