"""Movement tracking for one video: landmarks, side selection, repetitions and bar path.

Produces the measurement record the rules engine (assessment.py) and the
frontend overlay read. Coordinates are pixels of the converted video.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Callable

import numpy as np

from . import bar as bar_tracking
from . import config, pose, reps as rep_detection

SIDE_JOINTS = ("shoulder", "hip", "knee", "ankle", "heel", "toe", "ear", "wrist")


def analyze(video_path: Path, video_info: dict[str, Any], report: Callable[[float, str], None]) -> dict[str, Any]:
    poses, fps, width, height = pose.track(video_path, config.POSE_MODEL_PATH, lambda f, m: report(0.7 * f, m))
    n = len(poses)
    warnings: list[str] = []
    tracked = sum(p is not None for p in poses)
    if tracked == 0:
        return _empty(video_info, fps, width, height, n, ["No person was found in the video."])
    if tracked < 0.5 * n:
        warnings.append(f"A body was found in only {tracked} of {n} frames; results are partial.")

    side = _choose_side(poses)
    facing = _facing(poses, side)
    series = {joint: [_point(p, f"{side}_{joint}") for p in poses] for joint in SIDE_JOINTS}
    series["nose"] = [_point(p, "nose") for p in poses]
    torso = _median_distance(series["shoulder"], series["hip"])
    thigh = _median_distance(series["hip"], series["knee"])
    foot = _median_distance(series["heel"], series["toe"])
    shoulder_width = _median_distance(
        [_point(p, "left_shoulder") for p in poses], [_point(p, "right_shoulder") for p in poses]
    )

    hip_y = np.array([pt[1] if pt and pt[2] >= 0.4 else np.nan for pt in series["hip"]], dtype=float)
    detection = rep_detection.detect(hip_y, fps, thigh)
    if detection.reason:
        warnings.append(detection.reason)

    report(0.72, "Tracking the bar")
    bar = bar_tracking.track(video_path, poses, side, torso, lambda f, m: report(0.72 + 0.28 * f, m))
    warnings.append(bar.note)

    return {
        "video": {**video_info, "fps": fps, "width": width, "height": height, "frame_count": n},
        "tracked_frames": tracked,
        "side": side,
        "facing": facing,
        "scale": {"torso_px": torso, "thigh_px": thigh, "foot_px": foot, "shoulder_width_px": shoulder_width,
                  "shoulder_width_over_torso": (shoulder_width / torso) if torso else None},
        "landmarks": {name: [_round(pt) for pt in pts] for name, pts in series.items()},
        "bar": {"method": bar.method, "observed_frames": bar.observed_frames, "plate_radius_px": round(bar.plate_radius_px, 1), "plate_kind": bar.plate_kind,
                "points": [_round(pt) for pt in bar.points]},
        "hip_y_smoothed": [round(float(v), 1) for v in detection.hip_y_smoothed],
        "standing_hip_y": None if np.isnan(detection.standing_y) else round(detection.standing_y, 1),
        "hip_amplitude_px": round(detection.amplitude, 1),
        "reps": [r.as_dict(fps) for r in detection.reps],
        "warnings": warnings,
    }


def _empty(video_info, fps, width, height, n, warnings):
    return {
        "video": {**video_info, "fps": fps, "width": width, "height": height, "frame_count": n},
        "tracked_frames": 0, "side": None, "facing": 0, "scale": {}, "landmarks": {}, "bar": {"method": "none", "observed_frames": 0, "points": []},
        "hip_y_smoothed": [], "standing_hip_y": None, "hip_amplitude_px": 0, "reps": [], "warnings": warnings,
    }


def _point(p: pose.FramePose, key: str):
    return None if p is None else p[key]


def _round(pt):
    if pt is None:
        return None
    x, y, third = pt
    return [round(float(x), 1), round(float(y), 1), third if isinstance(third, str) else round(float(third), 3)]


def _choose_side(poses: list[pose.FramePose]) -> str:
    score = {"left": 0.0, "right": 0.0}
    for p in poses:
        if p is None:
            continue
        for side in score:
            score[side] += sum(p[f"{side}_{j}"][2] for j in ("shoulder", "hip", "knee", "ankle"))
    return "left" if score["left"] >= score["right"] else "right"


def _facing(poses: list[pose.FramePose], side: str) -> int:
    """+1 when the lifter faces image-right (toes right of heels), -1 when image-left."""
    signs = [
        np.sign(p[f"{side}_toe"][0] - p[f"{side}_heel"][0])
        for p in poses if p and p[f"{side}_toe"][2] > 0.4 and p[f"{side}_heel"][2] > 0.4
    ]
    return int(np.sign(np.median(signs))) or 1 if signs else 1


def _median_distance(a, b) -> float:
    d = [np.hypot(pa[0] - pb[0], pa[1] - pb[1]) for pa, pb in zip(a, b) if pa and pb and pa[2] > 0.4 and pb[2] > 0.4]
    return float(np.median(d)) if d else 0.0
