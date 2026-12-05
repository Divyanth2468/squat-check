"""The upload → tracking → assessment flow for one job, run on the worker thread."""

from __future__ import annotations

from . import analysis, assessment, config, feedback
from .jobs import Job
from .video import probe, transcode


def run_pipeline(job: Job) -> None:
    job.set_stage("transcoding", "Converting the video for analysis and playback", 0.05)
    video_path = job.dir / "video.mp4"
    transcode(job.original_path, video_path, config.ANALYSIS_MAX_WIDTH, config.ANALYSIS_FPS)
    job.video_path = video_path
    job.video_info = probe(video_path).as_dict()

    job.set_stage("tracking", "Finding body landmarks and the bar", 0.1)

    def report(fraction: float, message: str) -> None:
        job.set_stage("tracking", message, 0.1 + 0.75 * fraction)

    job.measurements = analysis.analyze(video_path, job.video_info, report)

    job.set_stage("assessing", "Assessing each repetition against the skill", 0.9)
    job.result = assess_with_skill(job.measurements, None)
    job.set_stage("done", "Analysis complete", 1.0)


def assess_with_skill(measurements: dict, skill_text: str | None) -> dict:
    """Rules engine plus wording; skill_text overrides the on-disk skill (used by re-assess)."""
    skill = assessment.load_skill(skill_text)
    result = assessment.assess(measurements, skill)
    feedback.write(result, skill)
    return result
