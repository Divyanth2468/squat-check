"""Per-frame body landmarks from MediaPipe Pose Landmarker (video mode)."""

from __future__ import annotations

from pathlib import Path
from typing import Callable

import cv2
import mediapipe as mp
from mediapipe.tasks.python import BaseOptions
from mediapipe.tasks.python import vision

# MediaPipe landmark indices we keep; everything else is dropped to keep results small.
LANDMARK_INDEX = {
    "nose": 0,
    "left_ear": 7, "right_ear": 8,
    "left_shoulder": 11, "right_shoulder": 12,
    "left_wrist": 15, "right_wrist": 16,
    "left_hip": 23, "right_hip": 24,
    "left_knee": 25, "right_knee": 26,
    "left_ankle": 27, "right_ankle": 28,
    "left_heel": 29, "right_heel": 30,
    "left_toe": 31, "right_toe": 32,
}

# name -> (x_px, y_px, visibility); None when no body was found in the frame.
FramePose = dict[str, tuple[float, float, float]] | None


def track(video_path: Path, model_path: Path, report: Callable[[float, str], None]) -> tuple[list[FramePose], float, int, int]:
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise RuntimeError("could not open the converted video")
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 1

    options = vision.PoseLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=str(model_path)),
        running_mode=vision.RunningMode.VIDEO,
        num_poses=1,
        min_pose_detection_confidence=0.5,
        min_pose_presence_confidence=0.5,
        min_tracking_confidence=0.5,
    )
    poses: list[FramePose] = []
    with vision.PoseLandmarker.create_from_options(options) as landmarker:
        index = 0
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
            result = landmarker.detect_for_video(image, int(index * 1000 / fps))
            poses.append(_extract(result, width, height))
            index += 1
            if index % 15 == 0:
                report(index / total, f"Tracking body landmarks ({index}/{total} frames)")
    cap.release()
    return poses, fps, width, height


def _extract(result: vision.PoseLandmarkerResult, width: int, height: int) -> FramePose:
    if not result.pose_landmarks:
        return None
    landmarks = result.pose_landmarks[0]
    return {
        name: (landmarks[i].x * width, landmarks[i].y * height, float(landmarks[i].visibility or 0.0))
        for name, i in LANDMARK_INDEX.items()
    }
