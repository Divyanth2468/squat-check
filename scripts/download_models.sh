#!/usr/bin/env bash
# Downloads the MediaPipe pose landmarker model used by app/pose.py.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p models
if [ ! -f models/pose_landmarker_full.task ]; then
  curl -L -o models/pose_landmarker_full.task \
    https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task
fi
ls -la models/
