"""Barbell tracking: find the plate as the largest solid dark disc near the shoulder, follow it, fill gaps.

Each frame's bar point carries a status: "observed" (plate found by the disc
detector or followed by the CSRT tracker) or "estimated" (placed from the
shoulder using the median plate-to-shoulder offset, or from the wrist when no
plate was ever found). Coloured bumper plates are not dark and will not be
found; that case falls back to the wrist estimate and is reported as such.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import cv2
import numpy as np

from .pose import FramePose

BarPoint = tuple[float, float, str] | None

DARK_VALUE_MAX = 70        # HSV V ceiling for "dark" plate pixels
MIN_RADIUS_OVER_TORSO = 0.3
MAX_RADIUS_OVER_TORSO = 0.9


@dataclass
class BarTrack:
    method: str  # "plate_tracker" | "wrist_estimate" | "none"
    points: list[BarPoint]
    observed_frames: int
    plate_radius_px: float
    note: str


def _detect_disc(frame: np.ndarray, centre: tuple[float, float], torso: float, search_radius: float,
                 prev_radius: float | None) -> tuple[float, float, float] | None:
    """Largest solid dark disc whose centre lies within search_radius of centre. Returns (x, y, r)."""
    h, w = frame.shape[:2]
    half = int(search_radius + MAX_RADIUS_OVER_TORSO * torso)
    x0, y0 = max(0, int(centre[0] - half)), max(0, int(centre[1] - half))
    x1, y1 = min(w, int(centre[0] + half)), min(h, int(centre[1] + half))
    if x1 - x0 < 10 or y1 - y0 < 10:
        return None
    hsv = cv2.cvtColor(frame[y0:y1, x0:x1], cv2.COLOR_BGR2HSV)
    mask = cv2.inRange(hsv, (0, 0, 0), (180, 255, DARK_VALUE_MAX))
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    filled = np.zeros_like(mask)
    cv2.drawContours(filled, contours, -1, 255, -1)  # fills the hub hole in the middle of the plate
    dist = cv2.distanceTransform(filled, cv2.DIST_L2, 5)
    ys, xs = np.mgrid[y0:y1, x0:x1]
    dist[np.hypot(xs - centre[0], ys - centre[1]) > search_radius] = 0
    r, _, _, (cx, cy) = (lambda mm: (mm[1], None, None, mm[3]))(cv2.minMaxLoc(dist))
    if r < MIN_RADIUS_OVER_TORSO * torso or r > MAX_RADIUS_OVER_TORSO * torso:
        return None
    if prev_radius and not (0.6 * prev_radius <= r <= 1.4 * prev_radius):
        return None
    return float(cx + x0), float(cy + y0), float(r)


def track(video_path: Path, poses: list[FramePose], side: str, torso: float,
          report: Callable[[float, str], None]) -> BarTrack:
    shoulder_key, wrist_key = f"{side}_shoulder", f"{side}_wrist"
    n = len(poses)
    points: list[BarPoint] = [None] * n
    radii: list[float] = []
    cap = cv2.VideoCapture(str(video_path))
    tracker = None
    prev: tuple[float, float] | None = None
    prev_radius: float | None = None
    observed = 0
    index = 0
    while True:
        ok, frame = cap.read()
        if not ok or index >= n:
            break
        pose = poses[index]
        shoulder = pose[shoulder_key][:2] if pose and pose[shoulder_key][2] > 0.4 else None
        found = None
        if prev is not None:
            found = _detect_disc(frame, prev, torso, 0.6 * torso, prev_radius)
        if found is None and shoulder is not None:
            found = _detect_disc(frame, shoulder, torso, 1.0 * torso, prev_radius)
        if found is not None:
            cx, cy, r = found
            radii.append(r)
            prev, prev_radius = (cx, cy), r
            tracker = cv2.TrackerCSRT_create()
            tracker.init(frame, (int(cx - r), int(cy - r), int(2 * r), int(2 * r)))
        elif tracker is not None and prev is not None:
            ok_t, box = tracker.update(frame)
            if ok_t:
                cx, cy = box[0] + box[2] / 2, box[1] + box[3] / 2
                if np.hypot(cx - prev[0], cy - prev[1]) < 0.6 * torso:
                    found = (cx, cy, prev_radius or 0.0)
                    prev = (cx, cy)
            if found is None:
                tracker, prev = None, None
        if found is not None:
            points[index] = (float(found[0]), float(found[1]), "observed")
            observed += 1
        index += 1
        if index % 30 == 0:
            report(index / n, f"Tracking the bar ({index}/{n} frames)")
    cap.release()

    if observed == 0:
        wrist_points = 0
        for i, pose in enumerate(poses):
            if pose and pose[wrist_key][2] > 0.4:
                points[i] = (pose[wrist_key][0], pose[wrist_key][1], "estimated")
                wrist_points += 1
        if wrist_points == 0:
            return BarTrack("none", points, 0, 0.0, "No plate was found and the wrist was not visible, so there is no bar path.")
        return BarTrack("wrist_estimate", points, 0, 0.0,
                        "No dark plate was found near the shoulders (coloured plates are not detected); the bar path is estimated from the wrist and should be read with caution.")

    offsets = np.array([
        (points[i][0] - poses[i][shoulder_key][0], points[i][1] - poses[i][shoulder_key][1])
        for i in range(n) if points[i] is not None and poses[i] and poses[i][shoulder_key][2] > 0.4
    ])
    filled = 0
    if len(offsets):
        dx, dy = np.median(offsets, axis=0)
        for i, pose in enumerate(poses):
            if points[i] is None and pose and pose[shoulder_key][2] > 0.4:
                points[i] = (pose[shoulder_key][0] + float(dx), pose[shoulder_key][1] + float(dy), "estimated")
                filled += 1
    note = f"Plate observed in {observed} of {n} frames" + (f"; {filled} frames placed from the shoulder." if filled else ".")
    return BarTrack("plate_tracker", points, observed, float(np.median(radii)), note)
