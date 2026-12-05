export type Rep = {
  index: number
  start_frame: number
  bottom_frame: number
  end_frame: number
  start_t: number
  bottom_t: number
  end_t: number
  dwell_seconds: number
}

export type BarPoint = [number, number, "observed" | "estimated"] | null
export type Landmark = [number, number, number] | null

export type Measurements = {
  video: { fps: number; width: number; height: number; frame_count: number; duration: number }
  tracked_frames: number
  side: string | null
  facing: number
  scale: { torso_px?: number; thigh_px?: number; foot_px?: number; shoulder_width_over_torso?: number | null }
  landmarks: Record<string, Landmark[]>
  bar: { method: string; observed_frames: number; plate_radius_px: number; plate_kind?: string; points: BarPoint[] }
  hip_y_smoothed: number[]
  standing_hip_y: number | null
  reps: Rep[]
  warnings: string[]
}

export type Verdict = "meets" | "does_not_meet" | "cannot_assess"

export type Finding = {
  rep: number | null
  rule_id: string
  title: string
  pages: number[]
  sources: { page: number; quote: string }[]
  assessable: string
  result: Verdict
  frame: number | null
  t: number | null
  measurement: { name: string; value: number; unit: string | null; basis: "observed" | "estimated" } | null
  explanation: string
  feedback: string
  uncertainty: string | null
}

export type Result = {
  skill_version: number
  side: string | null
  bar_method: string
  blocked: boolean
  reps: Rep[]
  findings: Finding[]
  summary: {
    headline: string
    text: string | null
    source: string
    llm_error?: string
    priorities: { rule_id: string; page: number; advice: string }[]
    per_rep: { rep: number; meets: number; does_not_meet: number; cannot_assess: number; failed_rules: string[] }[]
    not_assessable_from_side_view: string[]
  }
  assumptions: { rule_id: string; parameter: string; value: unknown; note: string | null }[]
  warnings: string[]
}

export type JobStatus = {
  job_id: string
  stage: "queued" | "transcoding" | "tracking" | "assessing" | "done" | "error"
  progress: number
  message: string
  error: string | null
  video_ready: boolean
  result_ready: boolean
}

export type Requirements = { formats: string[]; max_size_mb: number; max_duration_seconds: number; recording: string[] }
export type Sample = { name: string; url: string; size_mb: number }

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((body as { detail?: string }).detail || `HTTP ${res.status}`)
  return body as T
}

export const api = {
  requirements: () => fetch("/api/requirements").then((r) => json<Requirements>(r)),
  samples: () => fetch("/api/samples").then((r) => json<Sample[]>(r)),
  status: (id: string) => fetch(`/api/jobs/${id}`).then((r) => json<JobStatus>(r)),
  measurements: (id: string) => fetch(`/api/jobs/${id}/measurements`).then((r) => json<Measurements>(r)),
  result: (id: string) => fetch(`/api/jobs/${id}/result`).then((r) => json<Result>(r)),
  skill: () => fetch("/api/skill").then((r) => json<{ text: string }>(r)),
  reassess: (id: string, skill_text: string) =>
    fetch(`/api/jobs/${id}/reassess`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ skill_text }) }).then((r) => json<Result>(r)),
  videoUrl: (id: string) => `/api/jobs/${id}/video`,
}

/** Uploads with progress; resolves to the job id. */
export function upload(file: File, onProgress: (fraction: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open("POST", "/api/upload")
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total) }
    xhr.onload = () => {
      let data: { job_id?: string; detail?: string } = {}
      try { data = JSON.parse(xhr.responseText) } catch { /* non-JSON error page */ }
      if (xhr.status >= 200 && xhr.status < 300 && data.job_id) resolve(data.job_id)
      else reject(new Error(data.detail || `Upload failed (HTTP ${xhr.status})`))
    }
    xhr.onerror = () => reject(new Error("Upload failed: network error"))
    const body = new FormData()
    body.append("file", file)
    xhr.send(body)
  })
}

export const VERDICT_LABEL: Record<Verdict, string> = { meets: "Good", does_not_meet: "Needs work", cannot_assess: "Can't tell" }

export const fmt = (v: number) => (Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2))
