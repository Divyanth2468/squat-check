"""In-memory job store with a single worker thread.

One worker on purpose: pose tracking is CPU-bound and the free hosting tier has
two cores. Jobs live only for the life of the process.
"""

from __future__ import annotations

import logging
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

log = logging.getLogger(__name__)

STAGES = ("queued", "transcoding", "tracking", "assessing", "done", "error")


@dataclass
class Job:
    id: str
    dir: Path
    original_path: Path
    video_info: dict[str, Any]
    stage: str = "queued"
    progress: float = 0.0
    message: str = "Waiting for the worker"
    error: str | None = None
    created_at: float = field(default_factory=time.time)
    video_path: Path | None = None
    measurements: dict[str, Any] | None = None
    result: dict[str, Any] | None = None

    def set_stage(self, stage: str, message: str, progress: float | None = None) -> None:
        assert stage in STAGES, stage
        self.stage = stage
        self.message = message
        if progress is not None:
            self.progress = max(0.0, min(1.0, progress))

    def fail(self, message: str) -> None:
        self.stage = "error"
        self.error = message
        self.message = message

    def public(self) -> dict[str, Any]:
        return {
            "job_id": self.id,
            "stage": self.stage,
            "progress": round(self.progress, 3),
            "message": self.message,
            "error": self.error,
            "video_ready": self.video_path is not None,
            "result_ready": self.result is not None,
            "video_info": self.video_info,
        }


class JobStore:
    def __init__(self, workers: int = 1) -> None:
        self._jobs: dict[str, Job] = {}
        self._lock = threading.Lock()
        self._pool = ThreadPoolExecutor(max_workers=workers, thread_name_prefix="job")

    def create(self, job_id: str, job_dir: Path, original_path: Path, video_info: dict[str, Any]) -> Job:
        job = Job(id=job_id, dir=job_dir, original_path=original_path, video_info=video_info)
        with self._lock:
            self._jobs[job_id] = job
        return job

    def get(self, job_id: str) -> Job | None:
        with self._lock:
            return self._jobs.get(job_id)

    def submit(self, job: Job, work: Callable[[Job], None]) -> None:
        self._pool.submit(self._run, job, work)

    @staticmethod
    def _run(job: Job, work: Callable[[Job], None]) -> None:
        try:
            work(job)
        except Exception as exc:  # the worker must survive any job failure
            log.exception("job %s failed", job.id)
            job.fail(f"{type(exc).__name__}: {exc}")
