"""Plain-language wording of an assessment, by Gemini when a key is set, else from templates.

The model never decides a verdict. It receives the computed findings with
their rule ids, pages and the document-grounded feedback text, and writes a
short summary plus priorities. Anything it writes that cites a rule id not in
the skill is dropped; on any failure the template wording is used instead.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from . import config

log = logging.getLogger(__name__)

RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "priorities": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"rule_id": {"type": "string"}, "page": {"type": "integer"}, "advice": {"type": "string"}},
                "required": ["rule_id", "page", "advice"],
            },
        },
    },
    "required": ["summary", "priorities"],
}


def write(result: dict[str, Any], skill: dict[str, Any]) -> None:
    """Fills result['summary']['text'], ['priorities'] and ['source'] in place."""
    summary = result["summary"]
    summary["text"], summary["priorities"], summary["source"] = _template(result)
    if not config.GEMINI_API_KEY:
        return
    try:
        text, priorities = _gemini(result, skill)
        summary["text"], summary["priorities"], summary["source"] = text, priorities, "gemini"
    except Exception as exc:  # wording is optional; the verdicts above are what matters
        log.warning("gemini wording failed, using template: %s", exc)
        summary["llm_error"] = f"{type(exc).__name__}: {exc}"


def _template(result: dict[str, Any]) -> tuple[str, list[dict], str]:
    summary = result["summary"]
    fails = [f for f in result["findings"] if f["result"] == "does_not_meet"]
    seen, priorities = set(), []
    for f in fails:
        if f["rule_id"] in seen:
            continue
        seen.add(f["rule_id"])
        priorities.append({"rule_id": f["rule_id"], "page": f["pages"][0], "advice": f["feedback"]})
    text = summary["headline"]
    if priorities:
        text += " Start with: " + " ".join(p["advice"] for p in priorities[:2])
    return text, priorities[:3], "template"


def _gemini(result: dict[str, Any], skill: dict[str, Any]) -> tuple[str, list[dict]]:
    from google import genai
    from google.genai import types

    rule_ids = {r["id"] for r in skill["rules"]}
    pages_by_rule = {r["id"]: sorted({s["page"] for s in r["sources"]}) for r in skill["rules"]}
    compact = [
        {k: f[k] for k in ("rep", "rule_id", "title", "pages", "result", "t", "measurement", "feedback", "uncertainty")}
        for f in result["findings"]
    ]
    prompt = (
        "You write feedback for a person who just uploaded a video of their barbell squats. "
        "The verdicts below were computed by software against rules taken from a reference document; "
        "you must not change, soften or add verdicts, thresholds or advice that is not in the findings. "
        "Write for a non-technical lifter: short, concrete, kind. Cite rules by rule_id and page exactly as given. "
        "Report each finding on its own; do not infer that one finding caused another unless that finding's feedback text says so. "
        "'cannot_assess' means the video or landmarks could not settle it; say so plainly, never guess.\n\n"
        + ("The video could not be assessed at all; the headline says why. Your summary must restate that reason and what to do about it, "
           "and must not describe any repetitions or technique.\n" if result.get("blocked") else "")
        + f"Headline: {result['summary']['headline']}\n"
        f"Per rep counts: {json.dumps(result['summary']['per_rep'])}\n"
        f"Findings: {json.dumps(compact)}\n\n"
        "Return JSON with 'summary' (3-5 sentences: what went well, what did not, what could not be assessed and why) "
        "and 'priorities' (up to 3, most important first; each with rule_id, page and one sentence of advice drawn from that finding's feedback)."
    )
    client = genai.Client(api_key=config.GEMINI_API_KEY, http_options=types.HttpOptions(timeout=40_000))
    errors = []
    for model in config.GEMINI_MODELS:
        try:
            response = client.models.generate_content(
                model=model,
                contents=prompt,
                config=types.GenerateContentConfig(response_mime_type="application/json", response_json_schema=RESPONSE_SCHEMA, temperature=0.3),
            )
            break
        except Exception as exc:  # try the next model on quota/availability errors
            errors.append(f"{model}: {exc}")
    else:
        raise RuntimeError("; ".join(errors))
    data = json.loads(response.text)
    priorities = []
    for p in data.get("priorities", []):
        if p.get("rule_id") in rule_ids and p.get("page") in pages_by_rule[p["rule_id"]]:
            priorities.append({"rule_id": p["rule_id"], "page": int(p["page"]), "advice": str(p.get("advice", "")).strip()})
    text = str(data.get("summary", "")).strip()
    if not text:
        raise ValueError("empty summary")
    return text, priorities[:3]
