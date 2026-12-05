"""Starts the server, uploads a video, polls until done and prints the result.

Usage: .venv/bin/python scripts/smoke_test.py [video]
Without a video argument a 3 s synthetic clip is generated with ffmpeg.
"""

from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = 8765
BASE = f"http://127.0.0.1:{PORT}"


def wait_for_port(timeout: float = 20.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", PORT)) == 0:
                return
        time.sleep(0.2)
    raise SystemExit("server did not start")


def synthetic_video() -> Path:
    path = Path(tempfile.mkdtemp()) / "synthetic.mp4"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=3:size=640x480:rate=30", str(path)],
        check=True,
    )
    return path


def upload(path: Path) -> str:
    boundary = "----smoke"
    body = (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{path.name}\"\r\n"
        f"Content-Type: video/mp4\r\n\r\n"
    ).encode() + path.read_bytes() + f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(f"{BASE}/api/upload", data=body, method="POST")
    req.add_header("Content-Type", f"multipart/form-data; boundary={boundary}")
    with urllib.request.urlopen(req) as res:
        return json.load(res)["job_id"]


def get(path: str) -> dict:
    with urllib.request.urlopen(f"{BASE}{path}") as res:
        return json.load(res)


def main() -> None:
    video = Path(sys.argv[1]) if len(sys.argv) > 1 else synthetic_video()
    server = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--port", str(PORT), "--log-level", "warning"],
        cwd=ROOT, env={**os.environ, "DATA_DIR": tempfile.mkdtemp()},
    )
    try:
        wait_for_port()
        print("requirements:", get("/api/requirements")["formats"])
        job_id = upload(video)
        print("job:", job_id)
        started = time.time()
        while True:
            job = get(f"/api/jobs/{job_id}")
            print(f"  {job['stage']:<12} {job['progress']:.2f}  {job['message']}")
            if job["stage"] in ("done", "error"):
                break
            if time.time() - started > 600:
                raise SystemExit("timed out")
            time.sleep(1)
        if job["stage"] == "error":
            raise SystemExit("job failed: " + str(job["error"]))
        print("video_info:", job["video_info"])
        result = get(f"/api/jobs/{job_id}/result")
        print(json.dumps(result, indent=2)[:3000])
    finally:
        server.terminate()
        server.wait(timeout=10)


if __name__ == "__main__":
    main()
