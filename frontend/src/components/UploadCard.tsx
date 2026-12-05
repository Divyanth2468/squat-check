import { useEffect, useRef, useState, type DragEvent } from "react"
import { CheckCircle2, FileVideo, Loader2, UploadCloud } from "lucide-react"
import { api, type Requirements, type Sample } from "@/lib/api"
import type { Phase } from "@/App"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

const STAGES: { key: string; label: string }[] = [
  { key: "uploading", label: "Upload" },
  { key: "transcoding", label: "Convert" },
  { key: "tracking", label: "Track body & bar" },
  { key: "assessing", label: "Assess" },
  { key: "done", label: "Done" },
]
const STAGE_TITLE: Record<string, string> = {
  uploading: "Uploading your video", queued: "Waiting for the worker", transcoding: "Converting the video",
  tracking: "Tracking the body and the bar", assessing: "Checking each rep against the rules", done: "Done",
}

export function UploadCard({ phase, onAnalyse }: { phase: Phase; onAnalyse: (file: File) => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [req, setReq] = useState<Requirements | null>(null)
  const [samples, setSamples] = useState<Sample[]>([])
  const [dragging, setDragging] = useState(false)
  const [loadingSample, setLoadingSample] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const working = phase.kind === "working"

  useEffect(() => {
    api.requirements().then(setReq).catch(() => undefined)
    api.samples().then(setSamples).catch(() => undefined)
  }, [])

  const onDrop = (e: DragEvent) => {
    e.preventDefault(); setDragging(false)
    const f = e.dataTransfer.files[0]
    if (f) setFile(f)
  }
  const trySample = async (s: Sample) => {
    setLoadingSample(s.name)
    try {
      const blob = await (await fetch(s.url)).blob()
      const f = new File([blob], s.name, { type: blob.type || "video/mp4" })
      setFile(f)
      onAnalyse(f)
    } finally { setLoadingSample(null) }
  }

  const stageIndex = phase.kind === "working" ? STAGES.findIndex((s) => s.key === (phase.stage === "queued" ? "transcoding" : phase.stage)) : -1

  return (
    <Card>
      <CardContent className="space-y-5 pt-6">
        <ol className="flex flex-wrap gap-2 text-xs">
          {["Upload a side-view clip", "We track the body and the bar", "Every rep is checked against the document"].map((s, i) => (
            <li key={s} className={cn("rounded-full px-3 py-1", i === 0 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{i + 1}. {s}</li>
          ))}
        </ol>

        <div
          role="button" tabIndex={0}
          onClick={() => input.current?.click()}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.current?.click() } }}
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn("flex flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-10 text-center transition-colors",
            dragging ? "border-primary bg-accent" : "border-border bg-muted/40 hover:bg-muted/70")}
        >
          <input ref={input} type="file" accept="video/*,.mp4,.mov,.m4v,.webm,.avi,.mkv" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <UploadCloud className="size-8 text-muted-foreground" />
          <div className="text-lg font-medium">Drop a side-view video of one set</div>
          <div className="text-sm text-muted-foreground">
            or click to choose a file{req && <> · {req.formats.map((f) => f.toUpperCase()).join(", ")} · up to {req.max_size_mb} MB · up to {req.max_duration_seconds} s</>}
          </div>
          {file && <Badge variant="secondary" className="mt-1 gap-1"><FileVideo className="size-3" /> {file.name} · {(file.size / 1048576).toFixed(1)} MB</Badge>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button size="lg" disabled={!file || working} onClick={() => file && onAnalyse(file)}>
            {working ? <Loader2 className="size-4 animate-spin" /> : null} Analyse my squats
          </Button>
          {samples.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>No video handy? Try a sample:</span>
              {samples.map((s) => (
                <Button key={s.name} variant="outline" size="sm" disabled={working || loadingSample !== null} onClick={() => trySample(s)} title={`${s.name} · ${s.size_mb} MB`}>
                  {loadingSample === s.name ? <Loader2 className="size-3 animate-spin" /> : null}
                  {s.name.replace(/\.[^.]+$/, "").replace(/_/g, " ")}
                </Button>
              ))}
            </div>
          )}
        </div>

        {req && (
          <Accordion type="single" collapsible>
            <AccordionItem value="tips">
              <AccordionTrigger className="text-sm">How to film for a good result</AccordionTrigger>
              <AccordionContent>
                <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">{req.recording.map((r) => <li key={r}>{r}</li>)}</ul>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        )}

        {phase.kind === "working" && (
          <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
            <div className="flex items-center gap-2 font-medium">
              {phase.stage === "done" ? <CheckCircle2 className="size-4 text-emerald-500" /> : <Loader2 className="size-4 animate-spin" />}
              {STAGE_TITLE[phase.stage] ?? phase.stage}
            </div>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {STAGES.map((s, i) => (
                <span key={s.key} className={cn("rounded-full px-2.5 py-0.5", i < stageIndex || phase.stage === "done" ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : i === stageIndex ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{s.label}</span>
              ))}
            </div>
            <Progress value={phase.progress * 100} />
            <div className="text-xs text-muted-foreground">{phase.message}</div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
