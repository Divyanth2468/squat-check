"""ffmpeg/ffprobe wrappers: probe an upload and transcode it for analysis and playback."""

from __future__ import annotations

import json
import subprocess
from dataclasses import dataclass, asdict
from pathlib import Path


class VideoError(Exception):
    """The file is not a video we can work with; the message is safe to show the user."""


@dataclass
class VideoInfo:
    duration: float
    fps: float
    width: int
    height: int
    codec: str

    def as_dict(self) -> dict:
        return asdict(self)


def probe(path: Path) -> VideoInfo:
    cmd = [
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,r_frame_rate,codec_name,side_data_list:format=duration",
        "-of", "json", str(path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise VideoError("The file could not be read as a video.")
    data = json.loads(proc.stdout or "{}")
    streams = data.get("streams") or []
    if not streams:
        raise VideoError("The file has no video stream.")
    stream = streams[0]
    num, _, den = (stream.get("r_frame_rate") or "0/1").partition("/")
    fps = float(num) / float(den or 1) if float(den or 1) else 0.0
    duration = float((data.get("format") or {}).get("duration") or 0.0)
    width, height = int(stream.get("width") or 0), int(stream.get("height") or 0)
    # Phone videos carry a rotation tag; ffmpeg applies it when transcoding, so
    # report the displayed orientation here.
    for side in stream.get("side_data_list") or []:
        if abs(int(side.get("rotation") or 0)) % 180 == 90:
            width, height = height, width
    if duration <= 0 or width <= 0:
        raise VideoError("The video has no readable duration or size.")
    return VideoInfo(duration=duration, fps=fps, width=width, height=height, codec=stream.get("codec_name", ""))


def transcode(src: Path, dst: Path, max_width: int, fps: int) -> None:
    """Writes a browser-playable H.264 MP4 at a constant frame rate, downscaled to max_width."""
    cmd = [
        "ffmpeg", "-y", "-v", "error", "-i", str(src),
        "-vf", f"scale='min({max_width},iw)':-2",
        "-r", str(fps),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an",
        str(dst),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0 or not dst.exists():
        raise VideoError("The video could not be converted: " + (proc.stderr.strip()[-300:] or "unknown ffmpeg error"))
