import { useEffect, useRef, useState } from "react"
import { Play } from "lucide-react"
import type { Measurements, Rep, Result } from "@/lib/api"
import { drawOverlay, type OverlayOptions } from "@/components/overlay"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"

export type VideoController = { seek: (t: number) => void; playRange: (start: number, end: number) => void }

type Props = {
  src: string
  measurements: Measurements
  result: Result
  activeRep: number | null
  onSelectRep: (index: number) => void
  onTime: (t: number) => void
  controller: React.MutableRefObject<VideoController | null>
}

export function VideoPanel({ src, measurements: m, result, activeRep, onSelectRep, onTime, controller }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stopAt = useRef<number | null>(null)
  const [opts, setOpts] = useState<OverlayOptions>({ skeleton: true, bar: true, midfoot: true, angle: true })
  const optsRef = useRef(opts)
  optsRef.current = opts
  const [time, setTime] = useState(0)
  const duration = m.video.frame_count / m.video.fps

  useEffect(() => {
    controller.current = {
      seek: (t) => { const v = videoRef.current; if (!v) return; stopAt.current = null; v.pause(); v.currentTime = t },
      playRange: (start, end) => { const v = videoRef.current; if (!v) return; v.currentTime = start; stopAt.current = end; v.play() },
    }
    return () => { controller.current = null }
  }, [controller])

  useEffect(() => {
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const v = videoRef.current, c = canvasRef.current
      if (!v || !c || !v.videoWidth) return
      if (c.width !== v.clientWidth || c.height !== v.clientHeight) { c.width = v.clientWidth; c.height = v.clientHeight }
      drawOverlay(c.getContext("2d")!, c, m, v.currentTime, optsRef.current)
      if (stopAt.current != null && v.currentTime >= stopAt.current) { v.pause(); stopAt.current = null }
      setTime((t) => (Math.abs(t - v.currentTime) > 0.01 ? v.currentTime : t))
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [m])

  useEffect(() => { onTime(time) }, [time, onTime])

  const seekFromTimeline = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    controller.current?.seek(((e.clientX - rect.left) / rect.width) * duration)
  }

  return (
    <Card className="lg:sticky lg:top-20">
      <CardContent className="space-y-3 pt-6">
        <div className="relative overflow-hidden rounded-lg bg-black">
          <video ref={videoRef} src={src} controls playsInline className="block max-h-[62vh] w-full" />
          <canvas ref={canvasRef} className="pointer-events-none absolute left-0 top-0" />
        </div>

        <div className="relative h-7 cursor-pointer overflow-hidden rounded-md bg-muted" onClick={seekFromTimeline} title="Click to jump. Bands are repetitions; the red tick is the bottom of each.">
          {result.reps.map((r: Rep) => (
            <div key={r.index}>
              <div className={cn("absolute inset-y-0", r.index === activeRep ? "bg-primary/35" : "bg-primary/15")} style={{ left: `${(r.start_t / duration) * 100}%`, width: `${((r.end_t - r.start_t) / duration) * 100}%` }} />
              <div className="absolute inset-y-0 w-0.5 bg-red-500" style={{ left: `${(r.bottom_t / duration) * 100}%` }} />
              <span className="absolute top-1 text-[10px] leading-none text-foreground/80" style={{ left: `calc(${(r.start_t / duration) * 100}% + 4px)` }}>rep {r.index}</span>
            </div>
          ))}
          <div className="absolute inset-y-0 w-0.5 bg-foreground" style={{ left: `${(time / duration) * 100}%` }} />
        </div>

        <div className="flex flex-wrap gap-2">
          {result.reps.map((r) => (
            <div key={r.index} className="flex overflow-hidden rounded-md border">
              <Button variant="ghost" size="sm" className="rounded-none" onClick={() => { onSelectRep(r.index); controller.current?.playRange(r.start_t, r.end_t) }}><Play className="size-3.5" /> Rep {r.index}</Button>
              <Button variant="ghost" size="sm" className="rounded-none border-l text-muted-foreground" onClick={() => { onSelectRep(r.index); controller.current?.seek(r.bottom_t) }}>bottom</Button>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <ToggleGroup type="multiple" size="sm" variant="outline"
            value={Object.entries(opts).filter(([, v]) => v).map(([k]) => k)}
            onValueChange={(vals: string[]) => setOpts({ skeleton: vals.includes("skeleton"), bar: vals.includes("bar"), midfoot: vals.includes("midfoot"), angle: vals.includes("angle") })}>
            <ToggleGroupItem value="skeleton">Landmarks</ToggleGroupItem>
            <ToggleGroupItem value="bar">Bar path</ToggleGroupItem>
            <ToggleGroupItem value="midfoot">Midfoot</ToggleGroupItem>
            <ToggleGroupItem value="angle">Back angle</ToggleGroupItem>
          </ToggleGroup>
        </div>
        <p className="text-xs text-muted-foreground">
          <Dot c="#19d26b" /> confident landmark <Dot c="#ffb020" /> low-confidence <Dot c="#ffe600" /> bar seen <Dot c="#ff8c00" /> bar placed from the shoulder <Dot c="#ff50ff" /> midfoot
        </p>
      </CardContent>
    </Card>
  )
}

const Dot = ({ c }: { c: string }) => <span className="mx-1 inline-block size-2.5 rounded-full align-middle" style={{ background: c }} />
