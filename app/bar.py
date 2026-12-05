"""Barbell tracking: find the plate as the largest solid disc near the shoulder, follow it, fill gaps.

The plate is found as a solid disc in either a dark mask (iron/black rubber
plates) or a saturated-colour mask (bumper plates), using a distance transform
so thin rack bars that merge with the plate do not win. The disc must sit at
shoulder height: a dark pair of shorts at the hips is not a plate.

Each frame's bar point carries a status: "observed" (plate found by the disc
detector or followed by the CSRT tracker) or "estimated" (placed from the
shoulder using the median plate-to-shoulder offset, or from the wrist when no
plate was ever found).
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import cv2
import numpy as np

from .pose import FramePose

BarPoint = tuple[float, float, str] | None

DARK_VALUE_MAX = 70          # HSV V ceiling for "dark" plate pixels
COLOUR_SAT_MIN = 110         # HSV S floor for "coloured" plate pixels
COLOUR_VALUE_MIN = 60
MIN_RADIUS_OVER_TORSO = 0.3
MAX_RADIUS_OVER_TORSO = 1.3   # a close camera makes the near plate look larger than the torso is long
# The ring just outside a plate is mostly background; the inscribed circle of a shirt or shorts blob has a full ring.
# A plate-sized disc (a 450 mm plate is about half a torso length in radius) tolerates more clutter in its ring
# (racks, hair, the bar) than a small disc, which is more likely clothing.
RING_MAX_FILL_SMALL = 0.35
RING_MAX_FILL_PLATE_SIZED = 0.5
PLATE_SIZED_OVER_TORSO = 0.45
CANDIDATES_PER_MASK = 3
MIN_OBSERVED_SHARE = 0.25     # below this share of posed frames the plate detections are too sparse to trust
MAX_OFFSET_DRIFT = 0.4        # torso lengths a detection may stray from the median plate-to-shoulder offset
SHOULDER_SEARCH = 0.7        # torso lengths around the shoulder for a fresh detection
FOLLOW_SEARCH = 0.5          # torso lengths around the previous centre
MAX_BELOW_SHOULDER = 0.35    # disc centre may sit at most this far below the shoulder, in torso lengths


@dataclass
class BarTrack:
    method: str  # "plate_tracker" | "wrist_estimate" | "none"
    points: list[BarPoint]
    observed_frames: int
    plate_radius_px: float
    plate_kind: str  # "dark" | "colour" | ""
    note: str


def _masks(bgr: np.ndarray) -> dict[str, np.ndarray]:
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    return {
        "dark": cv2.inRange(hsv, (0, 0, 0), (180, 255, DARK_VALUE_MAX)),
        "colour": cv2.inRange(hsv, (0, COLOUR_SAT_MIN, COLOUR_VALUE_MIN), (180, 255, 255)),
    }


def _detect_disc(frame: np.ndarray, centre: tuple[float, float], torso: float, search_radius: float,
                 prev_radius: float | None, max_y: float | None, kinds: tuple[str, ...]) -> tuple[float, float, float, str] | None:
    """Largest solid disc (of the given mask kinds) whose centre lies within search_radius of centre and above max_y."""
    h, w = frame.shape[:2]
    half = int(search_radius + MAX_RADIUS_OVER_TORSO * torso)
    x0, y0 = max(0, int(centre[0] - half)), max(0, int(centre[1] - half))
    x1, y1 = min(w, int(centre[0] + half)), min(h, int(centre[1] + half))
    if x1 - x0 < 10 or y1 - y0 < 10:
        return None
    ys, xs = np.mgrid[y0:y1, x0:x1]
    outside = np.hypot(xs - centre[0], ys - centre[1]) > search_radius
    if max_y is not None:
        outside |= ys > max_y
    best = None
    for kind, mask in _masks(frame[y0:y1, x0:x1]).items():
        if kind not in kinds:
            continue
        contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        filled = np.zeros_like(mask)
        cv2.drawContours(filled, contours, -1, 255, -1)  # fills the hub hole in the middle of the plate
        dist = cv2.distanceTransform(filled, cv2.DIST_L2, 5)
        dist[outside] = 0
        for _ in range(CANDIDATES_PER_MASK):
            _, r, _, (cx, cy) = cv2.minMaxLoc(dist)
            if r < MIN_RADIUS_OVER_TORSO * torso:
                break
            d = np.hypot(xs - (cx + x0), ys - (cy + y0))
            dist[d < 1.2 * r] = 0  # whatever happens, do not pick this disc again
            if r > MAX_RADIUS_OVER_TORSO * torso or (prev_radius and not (0.6 * prev_radius <= r <= 1.4 * prev_radius)):
                continue
            if not _isolated(filled, d, r, RING_MAX_FILL_PLATE_SIZED if r >= PLATE_SIZED_OVER_TORSO * torso else RING_MAX_FILL_SMALL):
                continue
            if best is None or r > best[2]:
                best = (float(cx + x0), float(cy + y0), float(r), kind)
            break
    return best


def _isolated(filled: np.ndarray, d: np.ndarray, r: float, max_fill: float) -> bool:
    """True when the ring just outside the disc is mostly empty: a plate, not the inscribed circle of a bigger blob."""
    ring = (d >= 1.15 * r) & (d <= 1.5 * r)
    if not ring.any():
        return False
    return float(np.count_nonzero(filled[ring])) / float(np.count_nonzero(ring)) <= max_fill


def track(video_path: Path, poses: list[FramePose], side: str, torso: float,
          report: Callable[[float, str], None]) -> BarTrack:
    shoulder_key, wrist_key = f"{side}_shoulder", f"{side}_wrist"
    n = len(poses)
    points: list[BarPoint] = [None] * n
    radii: list[float] = []
    kinds: dict[str, int] = {"dark": 0, "colour": 0}
    cap = cv2.VideoCapture(str(video_path))
    tracker = None
    prev: tuple[float, float] | None = None
    prev_radius: float | None = None
    locked_kind: tuple[str, ...] = ("dark", "colour")
    observed = 0
    index = 0
    while True:
        ok, frame = cap.read()
        if not ok or index >= n:
            break
        pose = poses[index]
        shoulder = pose[shoulder_key][:2] if pose and pose[shoulder_key][2] > 0.4 else None
        max_y = shoulder[1] + MAX_BELOW_SHOULDER * torso if shoulder else None
        found = None
        if prev is not None:
            found = _detect_disc(frame, prev, torso, FOLLOW_SEARCH * torso, prev_radius, max_y, locked_kind)
        if found is None and shoulder is not None:
            found = _detect_disc(frame, shoulder, torso, SHOULDER_SEARCH * torso, prev_radius, max_y, locked_kind)
        if found is not None:
            cx, cy, r, kind = found
            radii.append(r)
            kinds[kind] += 1
            if len(radii) == 5:  # once the plate kind is clear, stop looking for the other kind
                locked_kind = (max(kinds, key=kinds.get),)
            prev, prev_radius = (cx, cy), r
            tracker = cv2.TrackerCSRT_create()
            tracker.init(frame, (int(cx - r), int(cy - r), int(2 * r), int(2 * r)))
        elif tracker is not None and prev is not None:
            ok_t, box = tracker.update(frame)
            if ok_t:
                cx, cy = box[0] + box[2] / 2, box[1] + box[3] / 2
                if np.hypot(cx - prev[0], cy - prev[1]) < FOLLOW_SEARCH * torso and (max_y is None or cy <= max_y):
                    found = (cx, cy, prev_radius or 0.0, "tracker")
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

    posed = sum(p is not None for p in poses)
    if observed < MIN_OBSERVED_SHARE * max(posed, 1):
        why = ("No plate was found near the shoulders" if observed == 0
               else f"A plate-like disc was seen in only {observed} of {posed} frames, too few to trust")
        return _wrist_fallback(poses, wrist_key, n, why)

    offsets = np.array([
        (points[i][0] - poses[i][shoulder_key][0], points[i][1] - poses[i][shoulder_key][1])
        for i in range(n) if points[i] is not None and poses[i] and poses[i][shoulder_key][2] > 0.4
    ])
    filled = demoted = 0
    if len(offsets):
        dx, dy = np.median(offsets, axis=0)
        for i, pose in enumerate(poses):
            if not (pose and pose[shoulder_key][2] > 0.4):
                continue
            expected = (pose[shoulder_key][0] + float(dx), pose[shoulder_key][1] + float(dy))
            if points[i] is None:
                points[i] = (*expected, "estimated")
                filled += 1
            elif np.hypot(points[i][0] - expected[0], points[i][1] - expected[1]) > MAX_OFFSET_DRIFT * torso:
                # The plate rides on the back, so its offset from the shoulder barely changes; a detection that
                # jumps away from the usual offset is clutter, not the plate.
                points[i] = (*expected, "estimated")
                demoted += 1
                observed -= 1
    if observed < MIN_OBSERVED_SHARE * max(posed, 1):
        return _wrist_fallback(poses, wrist_key, n, f"Plate-like detections were too inconsistent to trust ({observed} steady frames of {posed})")
    plate_kind = max(kinds, key=kinds.get)
    gaps = filled + demoted
    note = (f"{'Dark' if plate_kind == 'dark' else 'Coloured'} plate observed in {observed} of {n} frames"
            + (f"; {gaps} frames placed from the shoulder." if gaps else "."))
    return BarTrack("plate_tracker", points, observed, float(np.median(radii)), plate_kind, note)


def _wrist_fallback(poses: list[FramePose], wrist_key: str, n: int, why: str) -> BarTrack:
    points: list[BarPoint] = [None] * n
    wrist_points = 0
    for i, pose in enumerate(poses):
        if pose and pose[wrist_key][2] > 0.4:
            points[i] = (pose[wrist_key][0], pose[wrist_key][1], "estimated")
            wrist_points += 1
    if wrist_points == 0:
        return BarTrack("none", points, 0, 0.0, "", f"{why}, and the wrist was not visible, so there is no bar path.")
    return BarTrack("wrist_estimate", points, 0, 0.0, "",
                    f"{why}; the bar path is estimated from the wrist and should be read with caution.")
