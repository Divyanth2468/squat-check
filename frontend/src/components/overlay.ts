import type { Measurements } from "@/lib/api"

export type OverlayOptions = { skeleton: boolean; bar: boolean; midfoot: boolean; angle: boolean }

const BONES: [string, string][] = [["ear", "shoulder"], ["shoulder", "hip"], ["hip", "knee"], ["knee", "ankle"], ["ankle", "heel"], ["heel", "toe"], ["ankle", "toe"], ["ear", "nose"]]

export function frameAt(m: Measurements, time: number): number {
  return Math.min(m.video.frame_count - 1, Math.max(0, Math.round(time * m.video.fps)))
}

export function drawOverlay(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, m: Measurements, time: number, opt: OverlayOptions) {
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  const i = frameAt(m, time)
  const sx = canvas.width / m.video.width, sy = canvas.height / m.video.height
  const P = (p: readonly [number, number, ...unknown[]]): [number, number] => [p[0] * sx, p[1] * sy]
  const lm = m.landmarks || {}
  const at = (name: string) => (lm[name] ? lm[name][i] : null)

  if (opt.midfoot && at("heel") && at("toe")) {
    const [hx] = P(at("heel")!), [tx] = P(at("toe")!)
    const mx = (hx + tx) / 2
    ctx.strokeStyle = "rgba(255,80,255,.9)"; ctx.setLineDash([6, 4]); ctx.lineWidth = 1.5
    ctx.beginPath(); ctx.moveTo(mx, 0); ctx.lineTo(mx, canvas.height); ctx.stroke(); ctx.setLineDash([])
  }
  if (opt.bar && m.bar?.points.length) {
    const pts = m.bar.points
    ctx.lineWidth = 2.5
    for (let k = Math.max(1, i - 90); k <= i; k++) {
      const a = pts[k - 1], b = pts[k]
      if (!a || !b) continue
      ctx.strokeStyle = b[2] === "observed" ? "rgba(255,230,0,.9)" : "rgba(255,140,0,.9)"
      ctx.beginPath(); ctx.moveTo(...P(a)); ctx.lineTo(...P(b)); ctx.stroke()
    }
    const bp = pts[i]
    if (bp) {
      const [x, y] = P(bp)
      ctx.strokeStyle = bp[2] === "observed" ? "#ffe600" : "#ff8c00"; ctx.lineWidth = 2
      ctx.beginPath(); ctx.arc(x, y, Math.max(6, (m.bar.plate_radius_px || 0) * sx), 0, Math.PI * 2); ctx.stroke()
      ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fillStyle = ctx.strokeStyle; ctx.fill()
    }
  }
  if (opt.skeleton) {
    ctx.lineWidth = 2.5
    for (const [a, b] of BONES) {
      const pa = at(a), pb = at(b)
      if (!pa || !pb) continue
      ctx.strokeStyle = pa[2] >= 0.7 && pb[2] >= 0.7 ? "rgba(25,210,107,.95)" : "rgba(255,176,32,.95)"
      ctx.beginPath(); ctx.moveTo(...P(pa)); ctx.lineTo(...P(pb)); ctx.stroke()
    }
    for (const name of Object.keys(lm)) {
      const p = at(name)
      if (!p) continue
      const [x, y] = P(p)
      ctx.fillStyle = p[2] >= 0.7 ? "#19d26b" : "#ffb020"
      ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill()
    }
  }
  ctx.font = "13px system-ui, sans-serif"; ctx.fillStyle = "#fff"; ctx.strokeStyle = "rgba(0,0,0,.7)"; ctx.lineWidth = 3
  if (opt.angle && at("shoulder") && at("hip")) {
    const [sx1, sy1] = P(at("shoulder")!), [hx, hy] = P(at("hip")!)
    const angle = (Math.atan2(Math.abs(hy - sy1), Math.abs(sx1 - hx)) * 180) / Math.PI
    const text = `back ${angle.toFixed(0)}°`
    ctx.strokeText(text, hx + 10, hy - 10); ctx.fillText(text, hx + 10, hy - 10)
  }
  const rep = (m.reps || []).find((r) => i >= r.start_frame && i <= r.end_frame)
  const label = `${time.toFixed(2)} s` + (rep ? ` · rep ${rep.index}${Math.abs(i - rep.bottom_frame) <= 1 ? " · bottom" : ""}` : "")
  ctx.strokeText(label, 8, 18); ctx.fillText(label, 8, 18)
}
