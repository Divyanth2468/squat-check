"""Rules engine: measurements + skill.yaml → findings.

Verdicts are computed here, never by the language model. Every finding names
the rule, its reference pages, the frame it rests on, the measured value and
whether that value was observed or estimated.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import numpy as np
import yaml

from . import config

MEETS, FAILS, CANNOT = "meets", "does_not_meet", "cannot_assess"


def load_skill(text: str | None = None) -> dict[str, Any]:
    skill = yaml.safe_load(text if text is not None else config.SKILL_PATH.read_text())
    if not isinstance(skill, dict) or not isinstance(skill.get("rules"), list):
        raise ValueError("skill must be a mapping with a 'rules' list")
    for rule in skill["rules"]:
        for key in ("id", "title", "assessable", "sources", "feedback"):
            if key not in rule:
                raise ValueError(f"rule {rule.get('id', '?')} is missing '{key}'")
    return skill


def _param(rule: dict, name: str, key: str = "value"):
    return rule.get("parameters", {}).get(name, {}).get(key)


@dataclass
class Context:
    """Measurement arrays (NaN where untracked or below the usable visibility)."""

    fps: float
    facing: int
    foot: float
    torso: float
    reps: list[dict]
    joints: dict[str, np.ndarray]        # name -> (n, 2) pixel coordinates, NaN when unusable
    visibility: dict[str, np.ndarray]     # name -> (n,)
    bar: np.ndarray                       # (n, 2), NaN when absent
    bar_estimated: np.ndarray             # (n,) bool
    bar_method: str
    hip_y_smoothed: np.ndarray
    usable: float
    observed: float

    @classmethod
    def build(cls, m: dict[str, Any], skill: dict[str, Any]) -> "Context":
        conf = skill.get("video_requirements", {}).get("landmark_confidence", {}).get("parameters", {})
        usable = conf.get("usable_at_least", {}).get("value", 0.4)
        observed = conf.get("observed_at_least", {}).get("value", 0.7)
        n = m["video"]["frame_count"]
        joints, visibility = {}, {}
        for name, pts in m.get("landmarks", {}).items():
            xy = np.full((n, 2), np.nan)
            vis = np.zeros(n)
            for i, pt in enumerate(pts):
                if pt is not None:
                    vis[i] = pt[2]
                    if pt[2] >= usable:
                        xy[i] = pt[:2]
            joints[name], visibility[name] = xy, vis
        bar = np.full((n, 2), np.nan)
        est = np.zeros(n, dtype=bool)
        for i, pt in enumerate(m.get("bar", {}).get("points", [])):
            if pt is not None:
                bar[i] = pt[:2]
                est[i] = pt[2] != "observed"
        scale = m.get("scale", {})
        return cls(
            fps=m["video"]["fps"], facing=m.get("facing", 1) or 1,
            foot=scale.get("foot_px") or 0.0, torso=scale.get("torso_px") or 0.0,
            reps=m.get("reps", []), joints=joints, visibility=visibility,
            bar=bar, bar_estimated=est, bar_method=m.get("bar", {}).get("method", "none"),
            hip_y_smoothed=np.array(m.get("hip_y_smoothed", []), dtype=float),
            usable=usable, observed=observed,
        )

    def t(self, frame: int) -> float:
        return round(frame / self.fps, 3)

    def basis(self, frames: range | list[int], *names: str) -> str:
        """'observed' when every named landmark is confidently visible in all frames, else 'estimated'."""
        for name in names:
            if np.any(self.visibility[name][list(frames)] < self.observed):
                return "estimated"
        return "observed"

    def has(self, frames: range | list[int], *names: str) -> bool:
        return all(not np.isnan(self.joints[name][list(frames)]).any() for name in names)

    def back_angle(self, frame: int) -> float:
        s, h = self.joints["shoulder"][frame], self.joints["hip"][frame]
        return math.degrees(math.atan2(abs(h[1] - s[1]), abs(s[0] - h[0])))

    def bottom_band(self, rep: dict) -> range:
        half = max(1, int(round(self.fps * 0.05)))
        return range(max(rep["start_frame"], rep["bottom_frame"] - half), min(rep["end_frame"], rep["bottom_frame"] + half) + 1)


# ---------------------------------------------------------------- rule evaluators
# Each returns (result, value, frame, basis, note) or raises Unassessable(reason).

class Unassessable(Exception):
    pass


def eval_hip_below_knee_top(ctx: Context, rule: dict, rep: dict):
    band = ctx.bottom_band(rep)
    if not ctx.has(band, "hip", "knee") or ctx.foot <= 0:
        raise Unassessable("hip, knee or foot not tracked at the bottom")
    value = float(np.nanmean(ctx.joints["hip"][list(band), 1] - ctx.joints["knee"][list(band), 1]) / ctx.foot)
    meets_at = _param(rule, "meets_if_at_least")
    fails_below = _param(rule, "fails_if_below")
    result = MEETS if value >= meets_at else FAILS if value < fails_below else CANNOT
    note = None if result != CANNOT else "borderline: within the margin the landmark proxies cannot resolve"
    return result, value, rep["bottom_frame"], ctx.basis(band, "hip", "knee"), note


def eval_bar_offset_from_midfoot(ctx: Context, rule: dict, rep: dict):
    frames = range(rep["start_frame"], rep["end_frame"] + 1)
    if ctx.bar_method == "none" or ctx.foot <= 0:
        raise Unassessable("no bar path")
    idx = list(frames)
    midfoot = (ctx.joints["heel"][idx] + ctx.joints["toe"][idx]) / 2
    offset = (ctx.bar[idx, 0] - midfoot[:, 0]) * ctx.facing / ctx.foot
    if np.isnan(offset).all():
        raise Unassessable("bar or feet not tracked in this rep")
    k = int(np.nanargmax(np.abs(offset)))
    value = float(offset[k])
    limit = _param(rule, "meets_if_abs_offset_at_most")
    result = MEETS if abs(value) <= limit else FAILS
    basis = "estimated" if ctx.bar_estimated[idx].any() or ctx.basis(frames, "heel", "toe") == "estimated" else "observed"
    note = "bar position estimated from the wrist, not the plate" if ctx.bar_method == "wrist_estimate" else None
    return result, value, idx[k], basis, note


def eval_back_angle_at_bottom(ctx: Context, rule: dict, rep: dict):
    band = ctx.bottom_band(rep)
    if not ctx.has(band, "shoulder", "hip"):
        raise Unassessable("shoulder or hip not tracked at the bottom")
    value = float(np.mean([ctx.back_angle(f) for f in band]))
    target, within = _param(rule, "target"), _param(rule, "meets_if_within")
    if abs(value - target) <= within:
        return MEETS, value, rep["bottom_frame"], ctx.basis(band, "shoulder", "hip"), None
    if value > _param(rule, "too_vertical_if_above"):
        return "too_vertical", value, rep["bottom_frame"], ctx.basis(band, "shoulder", "hip"), None
    if value < _param(rule, "too_horizontal_if_below"):
        return "too_horizontal", value, rep["bottom_frame"], ctx.basis(band, "shoulder", "hip"), None
    return CANNOT, value, rep["bottom_frame"], ctx.basis(band, "shoulder", "hip"), "between the 'about 45' band and the clear-error thresholds"


def eval_back_angle_change_early_ascent(ctx: Context, rule: dict, rep: dict):
    b, end = rep["bottom_frame"], rep["end_frame"]
    hip = ctx.hip_y_smoothed
    if len(hip) <= end:
        raise Unassessable("hip trajectory missing")
    target = hip[b] - (hip[b] - hip[end]) / 3.0
    e = next((f for f in range(b, end + 1) if hip[f] <= target), None)
    if e is None or not ctx.has([b, e], "shoulder", "hip"):
        raise Unassessable("early ascent not tracked")
    value = ctx.back_angle(e) - ctx.back_angle(b)
    result = MEETS if value <= _param(rule, "meets_if_change_at_most") else FAILS if value > _param(rule, "fails_if_change_above") else CANNOT
    note = None if result != CANNOT else "borderline change"
    return result, float(value), e, ctx.basis([b, e], "shoulder", "hip"), note


def eval_knee_forward_of_toe(ctx: Context, rule: dict, rep: dict):
    band = ctx.bottom_band(rep)
    if not ctx.has(band, "knee", "toe") or ctx.foot <= 0:
        raise Unassessable("knee or toe not tracked at the bottom")
    idx = list(band)
    value = float(np.mean((ctx.joints["knee"][idx, 0] - ctx.joints["toe"][idx, 0]) * ctx.facing) / ctx.foot)
    lo, hi = _param(rule, "meets_if_between", "min"), _param(rule, "meets_if_between", "max")
    return (MEETS if lo <= value <= hi else FAILS), value, rep["bottom_frame"], ctx.basis(band, "knee", "toe"), None


MIN_FOOT_PX_FOR_HEEL = 40  # below this the heel landmark's jitter is a sizeable share of a foot length


def eval_heel_rise(ctx: Context, rule: dict, rep: dict):
    heel = ctx.joints["heel"][:, 1]
    if np.isnan(heel).all() or ctx.foot <= 0:
        raise Unassessable("heel not tracked")
    if ctx.foot < MIN_FOOT_PX_FOR_HEEL:
        raise Unassessable(f"the foot is only {ctx.foot:.0f} px long in this video, too small to tell a heel lift from landmark jitter")
    # Baseline: the heel while standing just before and after this rep; lift: the median heel height around the
    # bottom, where a heel comes up. Medians over short windows ignore the heel landmark's occasional jumps.
    n = len(heel)
    around = lambda f, half: list(range(max(0, f - half), min(n, f + half + 1)))  # noqa: E731
    standing = heel[around(rep["start_frame"], 5) + around(rep["end_frame"], 5)]
    window = around(rep["bottom_frame"], max(2, int(round(ctx.fps * 0.15))))
    bottom = heel[window]
    if np.isnan(standing).sum() > len(standing) - 4 or np.isnan(bottom).sum() > len(bottom) - 4:
        raise Unassessable("heel not tracked around this rep")
    value = float((np.nanmedian(standing) - np.nanmedian(bottom)) / ctx.foot)
    return (FAILS if value > _param(rule, "fails_if_rise_above") else MEETS), value, rep["bottom_frame"], ctx.basis(window, "heel"), None


def eval_head_tilt(ctx: Context, rule: dict, rep: dict):
    idx = list(range(rep["start_frame"], rep["end_frame"] + 1))
    ear, nose = ctx.joints["ear"][idx], ctx.joints["nose"][idx]
    ok = ~np.isnan(ear[:, 0]) & ~np.isnan(nose[:, 0])
    if ok.sum() < 0.5 * len(idx):
        raise Unassessable("face not visible for most of the rep")
    tilt = np.degrees(np.arctan2(ear[ok, 1] - nose[ok, 1], np.abs(nose[ok, 0] - ear[ok, 0])))
    value = float(np.mean(tilt))
    result = MEETS if value <= _param(rule, "meets_if_at_most") else FAILS if value > _param(rule, "fails_if_above") else CANNOT
    k = int(np.argmax(tilt))
    frame = np.array(idx)[ok][k]
    return result, value, int(frame), ctx.basis(idx, "ear", "nose") if ok.all() else "estimated", (None if result != CANNOT else "borderline tilt")


def eval_bar_height_vs_shoulder(ctx: Context, rule: dict, rep: dict):
    idx = list(range(max(0, rep["start_frame"] - 3), rep["start_frame"] + 4))
    if ctx.bar_method != "plate_tracker" or ctx.torso <= 0:
        raise Unassessable("plate not tracked, so bar height is unknown")
    ok = ~np.isnan(ctx.bar[idx, 1]) & ~ctx.bar_estimated[idx] & ~np.isnan(ctx.joints["shoulder"][idx, 1])
    if not ok.any():
        raise Unassessable("plate not observed in the standing frames")
    value = float(np.mean(ctx.joints["shoulder"][idx, 1][ok] - ctx.bar[idx, 1][ok]) / ctx.torso)
    result = MEETS if value <= _param(rule, "meets_if_at_most") else FAILS if value > _param(rule, "fails_if_above") else CANNOT
    note = "the plate is nearer the camera than the shoulder, so perspective shifts its centre; treat as indicative"
    return result, value, rep["start_frame"], "estimated", note


def eval_bottom_dwell_seconds(ctx: Context, rule: dict, rep: dict):
    value = float(rep.get("dwell_seconds", 0.0))
    return (MEETS if value <= _param(rule, "meets_if_at_most") else FAILS), value, rep["bottom_frame"], "observed", None


EVALUATORS = {
    "hip_below_knee_top": eval_hip_below_knee_top,
    "bar_offset_from_midfoot": eval_bar_offset_from_midfoot,
    "back_angle_at_bottom": eval_back_angle_at_bottom,
    "back_angle_change_early_ascent": eval_back_angle_change_early_ascent,
    "knee_forward_of_toe": eval_knee_forward_of_toe,
    "heel_rise": eval_heel_rise,
    "head_tilt": eval_head_tilt,
    "bar_height_vs_shoulder": eval_bar_height_vs_shoulder,
    "bottom_dwell_seconds": eval_bottom_dwell_seconds,
}

UNITS = {
    "hip_below_knee_top": "foot lengths below the knee",
    "bar_offset_from_midfoot": "foot lengths forward of midfoot",
    "back_angle_at_bottom": "degrees from the floor",
    "back_angle_change_early_ascent": "degrees more vertical",
    "knee_forward_of_toe": "foot lengths in front of the toes",
    "heel_rise": "foot lengths of heel lift",
    "head_tilt": "degrees of head tilt (negative = down)",
    "bar_height_vs_shoulder": "torso lengths above the shoulder",
    "bottom_dwell_seconds": "seconds at the bottom",
}


# ---------------------------------------------------------------- assessment

def assess(measurements: dict[str, Any], skill: dict[str, Any] | None = None) -> dict[str, Any]:
    skill = skill or load_skill()
    ctx = Context.build(measurements, skill)
    rules = [r for r in skill["rules"] if r.get("enabled", True)]
    warnings = list(measurements.get("warnings", []))
    findings: list[dict] = []

    blocker = _video_blocker(measurements, skill)
    if blocker:
        ctx.reps = []  # candidate reps from an unusable video are not reported as repetitions

    for rule in rules:
        if str(rule["assessable"]).lower() == "no":
            findings.append(_finding(rule, None, CANNOT, None, None, None, None, rule.get("not_assessable_reason"),
                                     rule["feedback"]["cannot_assess"]))
    if not blocker:
        for rep in ctx.reps:
            for rule in rules:
                if str(rule["assessable"]).lower() == "no":
                    continue
                findings.append(_evaluate(ctx, rule, rep))

    return {
        "skill_version": skill.get("version"),
        "document": skill.get("document"),
        "side": measurements.get("side"),
        "bar_method": ctx.bar_method,
        "reps": ctx.reps,
        "findings": findings,
        "summary": _summary(ctx, findings, blocker),
        "blocked": blocker is not None,
        "assumptions": _assumptions(rules),
        "warnings": warnings,
    }


def _video_blocker(m: dict[str, Any], skill: dict[str, Any]) -> str | None:
    if not m.get("landmarks"):
        return "No person was tracked, so nothing can be assessed."
    n, tracked = m["video"]["frame_count"], m.get("tracked_frames", 0)
    if n and tracked < 0.5 * n:
        return (f"The body was tracked in only {tracked} of {n} frames, so no repetition was assessed. "
                "Keep the whole body, head to feet, in frame for the entire set.")
    upright = _upright_fraction(m)
    if upright is not None and upright < 0.8:
        return (f"The lifter is not upright in the frame (shoulders above hips in only {upright:.0%} of tracked frames), "
                "so the video looks rotated or the camera was tilted. Rotate the video so the lifter stands upright and upload it again.")
    ratio = (m.get("scale") or {}).get("shoulder_width_over_torso")
    limit = skill.get("video_requirements", {}).get("side_view", {}).get("parameters", {}).get("max_shoulder_width_over_torso", {}).get("value")
    if ratio is not None and limit is not None and ratio > limit:
        return (f"This does not look like a side view (shoulder width is {ratio:.2f} of torso length; a profile keeps it under {limit}). "
                "The rules need a side view, so no repetition was assessed.")
    if not m.get("reps"):
        return "No squat repetition was recognised, so no rule was assessed."
    return None


def _upright_fraction(m: dict[str, Any]) -> float | None:
    """Share of tracked frames where the shoulder is above the hip by more than it is beside it."""
    lm = m.get("landmarks") or {}
    pairs = [(s, h) for s, h in zip(lm.get("shoulder", []), lm.get("hip", [])) if s and h and s[2] >= 0.4 and h[2] >= 0.4]
    if len(pairs) < 10:
        return None
    return sum((h[1] - s[1]) > abs(h[0] - s[0]) for s, h in pairs) / len(pairs)


def _evaluate(ctx: Context, rule: dict, rep: dict) -> dict:
    name = rule.get("measurement", {}).get("name")
    evaluator = EVALUATORS.get(name)
    if evaluator is None:
        return _finding(rule, rep, CANNOT, None, None, None, None, f"no evaluator for measurement '{name}'", rule["feedback"].get("cannot_assess", ""))
    try:
        result, value, frame, basis, note = evaluator(ctx, rule, rep)
    except Unassessable as why:
        return _finding(rule, rep, CANNOT, None, rep["bottom_frame"], None, None, str(why), rule["feedback"].get("cannot_assess", ""), ctx.fps)
    feedback_key = result
    if result in ("too_vertical", "too_horizontal"):
        feedback_key, result = result, FAILS
    feedback = rule["feedback"].get(feedback_key) or rule["feedback"].get(result, "")
    return _finding(rule, rep, result, value, frame, basis, UNITS.get(name), note, feedback, ctx.fps)


def _finding(rule, rep, result, value, frame, basis, unit, note, feedback, fps: float | None = None) -> dict:
    return {
        "rep": None if rep is None else rep["index"],
        "rule_id": rule["id"],
        "title": rule["title"],
        "pages": sorted({s["page"] for s in rule["sources"]}),
        "sources": rule["sources"],
        "assessable": str(rule["assessable"]),
        "result": result,
        "frame": frame,
        "t": None if frame is None or not fps else round(frame / fps, 3),
        "measurement": None if value is None else {"name": rule.get("measurement", {}).get("name"), "value": round(value, 3), "unit": unit, "basis": basis},
        "explanation": _explain(rule, result, value, unit, note),
        "feedback": feedback,
        "uncertainty": note,
    }


def _explain(rule, result, value, unit, note) -> str:
    if value is None:
        return f"Cannot assess: {note or 'no measurement'}."
    thresholds = ", ".join(
        f"{k} {v.get('value', v.get('min', ''))}{('–' + str(v['max'])) if 'max' in v else ''} ({v.get('basis', '?')})"
        for k, v in rule.get("parameters", {}).items()
    )
    return f"Measured {value:.2f} {unit}; thresholds: {thresholds}."


def _summary(ctx: Context, findings: list[dict], blocker: str | None) -> dict:
    per_rep = []
    for rep in ctx.reps:
        own = [f for f in findings if f["rep"] == rep["index"]]
        per_rep.append({
            "rep": rep["index"],
            "meets": sum(f["result"] == MEETS for f in own),
            "does_not_meet": sum(f["result"] == FAILS for f in own),
            "cannot_assess": sum(f["result"] == CANNOT for f in own),
            "failed_rules": [f["rule_id"] for f in own if f["result"] == FAILS],
        })
    not_from_side = [f["rule_id"] for f in findings if f["rep"] is None]
    if blocker:
        headline = blocker
    elif not per_rep:
        headline = "No repetition was assessed."
    else:
        titles = {f["rule_id"]: f["title"] for f in findings}
        fails = sorted({r for p in per_rep for r in p["failed_rules"]})
        n_rules = len([f for f in findings if f["rep"] == per_rep[0]["rep"]])
        reps_word = "1 repetition" if len(per_rep) == 1 else f"{len(per_rep)} repetitions"
        headline = (f"{reps_word} checked against {n_rules} rules. "
                    + (f"Needs work: {'; '.join(titles.get(r, r).lower() for r in fails)}." if fails else "Every rule that can be checked from the side was met in every rep."))
    return {"headline": headline, "per_rep": per_rep, "not_assessable_from_side_view": not_from_side, "text": None}


def _assumptions(rules: list[dict]) -> list[dict]:
    out = []
    for rule in rules:
        for name, p in rule.get("parameters", {}).items():
            if isinstance(p, dict) and p.get("basis") == "app_assumption":
                out.append({"rule_id": rule["id"], "parameter": name, "value": p.get("value", {k: v for k, v in p.items() if k in ("min", "max")}), "note": p.get("note")})
    return out
