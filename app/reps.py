"""Repetition detection from the vertical hip trajectory."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy.signal import find_peaks, savgol_filter


@dataclass
class Rep:
    index: int
    start: int
    bottom: int
    end: int
    dwell_frames: int

    def as_dict(self, fps: float) -> dict:
        return {
            "index": self.index,
            "start_frame": self.start, "bottom_frame": self.bottom, "end_frame": self.end,
            "start_t": round(self.start / fps, 3), "bottom_t": round(self.bottom / fps, 3), "end_t": round(self.end / fps, 3),
            "dwell_seconds": round(self.dwell_frames / fps, 3),
        }


@dataclass
class RepDetection:
    reps: list[Rep]
    hip_y_smoothed: np.ndarray
    standing_y: float
    amplitude: float
    reason: str | None  # why no reps were found, when none were


def detect(hip_y: np.ndarray, fps: float, thigh_length: float) -> RepDetection:
    """hip_y: pixel y of the hip per frame (larger = lower in the image), NaN where untracked."""
    n = len(hip_y)
    valid = ~np.isnan(hip_y)
    if valid.sum() < fps:  # under a second of tracked hips
        return RepDetection([], hip_y, float("nan"), 0.0, "The hips were tracked in too few frames.")
    filled = np.interp(np.arange(n), np.flatnonzero(valid), hip_y[valid])
    window = int(fps * 0.3) | 1
    smoothed = savgol_filter(filled, max(window, 5), 2) if n > window else filled

    standing_y = float(np.percentile(smoothed, 10))
    amplitude = float(smoothed.max() - standing_y)
    if thigh_length > 0 and amplitude < 0.45 * thigh_length:
        return RepDetection([], smoothed, standing_y, amplitude, "The hips did not travel far enough for a squat to be recognised.")

    peaks, _ = find_peaks(smoothed, prominence=0.4 * amplitude, distance=max(1, int(0.6 * fps)))
    peaks = [int(p) for p in peaks if smoothed[p] - standing_y > 0.6 * amplitude]
    if not peaks:
        return RepDetection([], smoothed, standing_y, amplitude, "No clear bottom position was found.")

    threshold = standing_y + 0.15 * amplitude
    peaks = _merge_bounces(peaks, smoothed, standing_y + 0.5 * amplitude)
    reps: list[Rep] = []
    for k, bottom in enumerate(peaks):
        left_bound = (peaks[k - 1] + int(np.argmin(smoothed[peaks[k - 1]:bottom]))) if k > 0 else 0
        right_bound = (bottom + int(np.argmin(smoothed[bottom:peaks[k + 1]]))) if k + 1 < len(peaks) else n - 1
        start = bottom
        while start > left_bound and smoothed[start] > threshold:
            start -= 1
        end = bottom
        while end < right_bound and smoothed[end] > threshold:
            end += 1
        band = smoothed[bottom] - 0.05 * amplitude
        lo = bottom
        while lo > start and smoothed[lo - 1] >= band:
            lo -= 1
        hi = bottom
        while hi < end and smoothed[hi + 1] >= band:
            hi += 1
        reps.append(Rep(index=len(reps) + 1, start=start, bottom=bottom, end=end, dwell_frames=hi - lo + 1))
    return RepDetection(reps, smoothed, standing_y, amplitude, None)


def _merge_bounces(peaks: list[int], smoothed: np.ndarray, rise_y: float) -> list[int]:
    """Two bottoms are one rep unless the hips rise above rise_y between them (a double bounce is not two reps)."""
    merged = [peaks[0]]
    for p in peaks[1:]:
        between = smoothed[merged[-1]:p + 1]
        if between.min() < rise_y:
            merged.append(p)
        elif smoothed[p] > smoothed[merged[-1]]:
            merged[-1] = p  # keep the deeper of the two bottoms
    return merged
