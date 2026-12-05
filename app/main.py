"""HTTP API and static frontend."""

from __future__ import annotations

import logging
import shutil
import uuid
from pathlib import Path

import yaml
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import config
from .jobs import JobStore
from .pipeline import assess_with_skill, run_pipeline
from .video import VideoError, probe

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

app = FastAPI(title="Squat Analysis")
store = JobStore()
config.DATA_DIR.mkdir(parents=True, exist_ok=True)


@app.get("/api/requirements")
def upload_requirements() -> dict:
    return config.UPLOAD_REQUIREMENTS


@app.post("/api/upload")
async def upload(file: UploadFile = File(...)) -> dict:
    ext = Path(file.filename or "").suffix.lower()
    if ext not in config.ALLOWED_EXTENSIONS:
        raise HTTPException(400, f"Unsupported file type '{ext or 'none'}'. Allowed: {', '.join(config.UPLOAD_REQUIREMENTS['formats'])}.")

    job_id = uuid.uuid4().hex[:12]
    job_dir = config.DATA_DIR / job_id
    job_dir.mkdir(parents=True)
    original = job_dir / f"original{ext}"
    try:
        size = 0
        with original.open("wb") as out:
            while chunk := await file.read(1 << 20):
                size += len(chunk)
                if size > config.MAX_UPLOAD_BYTES:
                    raise HTTPException(413, f"The file is larger than {config.UPLOAD_REQUIREMENTS['max_size_mb']} MB.")
                out.write(chunk)
        try:
            info = probe(original)
        except VideoError as exc:
            raise HTTPException(400, str(exc)) from exc
        if info.duration > config.MAX_DURATION_SECONDS:
            raise HTTPException(400, f"The video is {info.duration:.0f} s long; the limit is {config.MAX_DURATION_SECONDS} s. Trim it to one set.")
    except HTTPException:
        shutil.rmtree(job_dir, ignore_errors=True)
        raise

    job = store.create(job_id, job_dir, original, info.as_dict())
    store.submit(job, run_pipeline)
    return {"job_id": job.id}


def _job_or_404(job_id: str):
    job = store.get(job_id)
    if job is None:
        raise HTTPException(404, "Unknown job. Jobs are kept only while the server is running.")
    return job


@app.get("/api/jobs/{job_id}")
def job_status(job_id: str) -> dict:
    return _job_or_404(job_id).public()


@app.get("/api/jobs/{job_id}/result")
def job_result(job_id: str) -> dict:
    job = _job_or_404(job_id)
    if job.result is None:
        raise HTTPException(409, "The result is not ready yet.")
    return job.result


@app.get("/api/jobs/{job_id}/measurements")
def job_measurements(job_id: str) -> dict:
    job = _job_or_404(job_id)
    if job.measurements is None:
        raise HTTPException(409, "Tracking has not finished yet.")
    return job.measurements


class ReassessRequest(BaseModel):
    skill_text: str


@app.post("/api/jobs/{job_id}/reassess")
def job_reassess(job_id: str, body: ReassessRequest) -> dict:
    """Re-runs the rules engine with an edited skill on the cached measurements; tracking is not repeated."""
    job = _job_or_404(job_id)
    if job.measurements is None:
        raise HTTPException(409, "Tracking has not finished yet.")
    try:
        job.result = assess_with_skill(job.measurements, body.skill_text)
    except (yaml.YAMLError, ValueError) as exc:
        raise HTTPException(400, f"The skill could not be read: {exc}") from exc
    return job.result


@app.get("/api/skill")
def skill_text() -> dict:
    return {"text": config.SKILL_PATH.read_text()}


@app.get("/api/jobs/{job_id}/video")
def job_video(job_id: str) -> FileResponse:
    job = _job_or_404(job_id)
    if job.video_path is None:
        raise HTTPException(409, "The video is still being converted.")
    return FileResponse(job.video_path, media_type="video/mp4")


@app.get("/api/samples")
def samples() -> list[dict]:
    """Sample clips in samples/ (not shipped in the repository), offered as one-click uploads."""
    if not config.SAMPLES_DIR.is_dir():
        return []
    return [
        {"name": p.name, "url": f"/samples/{p.name}", "size_mb": round(p.stat().st_size / 1048576, 1)}
        for p in sorted(config.SAMPLES_DIR.iterdir()) if p.suffix.lower() in config.ALLOWED_EXTENSIONS
    ]


if config.SAMPLES_DIR.is_dir():
    app.mount("/samples", StaticFiles(directory=config.SAMPLES_DIR), name="samples")
app.mount("/", StaticFiles(directory=config.STATIC_DIR, html=True), name="static")
