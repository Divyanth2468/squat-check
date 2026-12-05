import { useMemo } from "react"
import type { Measurements, Result } from "@/lib/api"

type ChartProps = { m: Measurements; result: Result; time: number; onSeek: (t: number) => void }

/** Hip height over time with repetition bands; the hips go down in the image, so the axis is flipped to read naturally. */
export function HipChart({ m, result, time, onSeek }: ChartProps) {
  const ys = m.hip_y_smoothed
  if (!ys.length) return null
  const fps = m.video.fps, dur = ys.length / fps
  const min = Math.min(...ys), max = Math.max(...ys)
  const W = 600, H = 120, pad = 6
  const X = (i: number) => (i / ys.length) * W
  const Y = (y: number) => pad + ((y - min) / (max - min || 1)) * (H - 2 * pad)
  const path = ys.map((y, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(y).toFixed(1)}`).join(" ")
  return (
    <Chart title="Hip height" subtitle="lower on the chart = deeper; bands are reps, ticks are bottoms" W={W} H={H} dur={dur} time={time} onSeek={onSeek}>
      {result.reps.map((r) => (
        <g key={r.index}>
          <rect x={X(r.start_frame)} y={0} width={X(r.end_frame) - X(r.start_frame)} height={H} className="fill-primary/10" />
          <line x1={X(r.bottom_frame)} x2={X(r.bottom_frame)} y1={0} y2={H} className="stroke-red-500" strokeWidth={1} />
        </g>
      ))}
      {m.standing_hip_y != null && <line x1={0} x2={W} y1={Y(m.standing_hip_y)} y2={Y(m.standing_hip_y)} className="stroke-muted-foreground/60" strokeDasharray="4 3" />}
      <path d={path} fill="none" className="stroke-foreground" strokeWidth={1.5} />
    </Chart>
  )
}

/** Bar centre forward (+) or behind (−) the midfoot, in foot lengths, with the tolerance band from the skill. */
export function BarOffsetChart({ m, result, time, onSeek }: ChartProps) {
  const series = useMemo(() => {
    const foot = m.scale.foot_px || 0
    const heel = m.landmarks.heel, toe = m.landmarks.toe, pts = m.bar?.points
    if (!foot || !heel || !toe || !pts) return []
    return pts.map((p, i) => {
      const h = heel[i], t = toe[i]
      if (!p || !h || !t) return null
      return ((p[0] - (h[0] + t[0]) / 2) * (m.facing || 1)) / foot
    })
  }, [m])
  if (!series.length || series.every((v) => v === null)) return null
  const tol = Number(result.assumptions.find((a) => a.rule_id === "bar_over_midfoot" && a.parameter === "meets_if_abs_offset_at_most")?.value ?? 0.25)
  const fps = m.video.fps, dur = series.length / fps
  const vals = series.filter((v): v is number => v !== null)
  const lim = Math.max(tol * 1.5, ...vals.map(Math.abs))
  const W = 600, H = 120
  const X = (i: number) => (i / series.length) * W
  const Y = (v: number) => H / 2 - (v / lim) * (H / 2 - 4)
  let d = ""
  series.forEach((v, i) => { if (v === null) { d += " "; return } d += `${d.endsWith(" ") || !d ? "M" : "L"}${X(i).toFixed(1)},${Y(v).toFixed(1)}` })
  return (
    <Chart title="Bar over midfoot" subtitle={`above the line = forward of midfoot; shaded band = within ±${tol} foot lengths (app assumption)`} W={W} H={H} dur={dur} time={time} onSeek={onSeek}>
      <rect x={0} y={Y(tol)} width={W} height={Y(-tol) - Y(tol)} className="fill-emerald-500/15" />
      <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="stroke-muted-foreground/60" strokeDasharray="4 3" />
      {result.reps.map((r) => <line key={r.index} x1={X(r.bottom_frame)} x2={X(r.bottom_frame)} y1={0} y2={H} className="stroke-red-500" strokeWidth={1} />)}
      <path d={d} fill="none" className="stroke-yellow-500" strokeWidth={1.5} />
    </Chart>
  )
}

function Chart({ title, subtitle, W, H, dur, time, onSeek, children }: { title: string; subtitle: string; W: number; H: number; dur: number; time: number; onSeek: (t: number) => void; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{title}</span>
        <span className="truncate text-xs text-muted-foreground">{subtitle}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-28 w-full cursor-pointer rounded-md border bg-muted/30"
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onSeek(((e.clientX - r.left) / r.width) * dur) }}>
        {children}
        <line x1={(time / dur) * W} x2={(time / dur) * W} y1={0} y2={H} className="stroke-foreground" strokeWidth={1.5} />
      </svg>
    </div>
  )
}
