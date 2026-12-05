import { useCallback, useRef, useState } from "react"
import { AlertTriangle, BookOpenText, Play, Sparkles } from "lucide-react"
import type { Session } from "@/App"
import { api, type Finding, type Result } from "@/lib/api"
import { VideoPanel, type VideoController } from "@/components/VideoPanel"
import { RepRuleMatrix } from "@/components/RepRuleMatrix"
import { FindingsPanel } from "@/components/FindingsPanel"
import { FindingSheet } from "@/components/FindingSheet"
import { SkillSheet } from "@/components/SkillSheet"
import { BarOffsetChart, HipChart } from "@/components/Charts"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"

const BAR_METHOD: Record<string, string> = { plate_tracker: "plate detected and followed", wrist_estimate: "estimated from the wrist (no plate found)", none: "not found" }

export function ResultView({ session, onResultChange }: { session: Session; onResultChange: (r: Result, skillText: string) => void }) {
  const { jobId, measurements: m, result: r } = session
  const [activeRep, setActiveRep] = useState<number | null>(r.reps[0]?.index ?? null)
  const [open, setOpen] = useState<Finding | null>(null)
  const [time, setTime] = useState(0)
  const controller = useRef<VideoController | null>(null)
  const seek = useCallback((t: number) => controller.current?.seek(t), [])
  const onTime = useCallback((t: number) => setTime(t), [])
  const pick = (f: Finding) => { if (f.rep !== null) setActiveRep(f.rep); if (f.t != null) seek(f.t); setOpen(f) }
  const titleOf = (id: string) => r.findings.find((f) => f.rule_id === id)?.title ?? id

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-xl leading-snug">{r.summary.headline}</CardTitle>
          {r.summary.text && <CardDescription className="max-w-4xl text-base text-foreground/85">{r.summary.text}</CardDescription>}
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className="space-y-3">
              {r.summary.priorities.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Fix first</div>
                  {r.summary.priorities.map((p, i) => {
                    const f = r.findings.find((x) => x.rule_id === p.rule_id && x.result === "does_not_meet")
                    return (
                      <div key={p.rule_id} className="flex items-start gap-3 rounded-lg border border-l-4 border-l-red-500 p-3">
                        <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-xs font-semibold text-red-600 dark:text-red-400">{i + 1}</div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 font-medium">{titleOf(p.rule_id)} <Badge variant="outline" className="font-normal">ref p{p.page}</Badge></div>
                          <p className="text-sm text-muted-foreground">{p.advice}</p>
                        </div>
                        {f && f.t != null && <Button size="sm" variant="outline" onClick={() => pick(f)}><Play className="size-3.5" /> Show me</Button>}
                      </div>
                    )
                  })}
                </div>
              )}
              {r.warnings.filter((w) => !/^(Dark|Coloured) plate observed/.test(w)).map((w) => (
                <Alert key={w}><AlertTriangle className="size-4" /><AlertTitle>Note</AlertTitle><AlertDescription>{w}</AlertDescription></Alert>
              ))}
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Sparkles className="size-3.5" /> Wording: {r.summary.source === "gemini" ? "Gemini, from the findings below" : `template text${r.summary.llm_error ? " (Gemini was unavailable)" : ""}`}. Every verdict is computed from the measurements; the language model only phrases them.</p>
            </div>
            <div>
              <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Rules × reps</div>
              <RepRuleMatrix result={r} activeRep={activeRep} onPick={pick} />
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start">
        <VideoPanel src={api.videoUrl(jobId)} measurements={m} result={r} activeRep={activeRep} onSelectRep={setActiveRep} onTime={onTime} controller={controller} />
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">Findings{activeRep !== null && ` for rep ${activeRep}`}</CardTitle>
              <SkillSheet jobId={jobId} skillText={session.skillText} result={r} onResult={onResultChange}>
                <Button variant="outline" size="sm"><BookOpenText className="size-4" /> Rules &amp; assumptions</Button>
              </SkillSheet>
            </CardHeader>
            <CardContent><FindingsPanel result={r} activeRep={activeRep} onSelectRep={setActiveRep} onOpen={pick} /></CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">Measurements over time</CardTitle><CardDescription>Click a chart to jump the video there.</CardDescription></CardHeader>
            <CardContent className="space-y-4">
              <HipChart m={m} result={r} time={time} onSeek={seek} />
              <BarOffsetChart m={m} result={r} time={time} onSeek={seek} />
            </CardContent>
          </Card>
        </div>
      </div>

      <Card>
        <CardContent className="pt-6">
          <Accordion type="single" collapsible>
            <AccordionItem value="about" className="border-none">
              <AccordionTrigger className="py-1 text-sm">What is automatic, what is estimated, what is not checked</AccordionTrigger>
              <AccordionContent>
                <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                  <li><b className="text-foreground">Body landmarks:</b> MediaPipe Pose on every frame. Points below the confidence floor are drawn amber and reported as estimates.</li>
                  <li><b className="text-foreground">Bar:</b> the largest isolated solid disc (dark or coloured) near the shoulder, followed frame to frame; this video: {BAR_METHOD[r.bar_method] ?? r.bar_method}. Side tracked: {r.side ?? "none"}.</li>
                  <li><b className="text-foreground">Repetitions:</b> from the hip trajectory. Depth, angles and distances use landmark proxies; a finding says "can't tell" when a proxy cannot settle the rule.</li>
                  <li><b className="text-foreground">Verdicts:</b> the rules engine. <b className="text-foreground">Wording:</b> Gemini, or templates when it is unavailable. Nothing is mocked: one process runs the whole flow on your upload.</li>
                </ul>
                <p className="mt-2 text-xs text-muted-foreground"><a className="underline" href={`/api/jobs/${jobId}/measurements`} target="_blank" rel="noreferrer">Raw measurements (JSON)</a> · <a className="underline" href={`/api/jobs/${jobId}/result`} target="_blank" rel="noreferrer">Raw result (JSON)</a></p>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </CardContent>
      </Card>

      <FindingSheet finding={open} onClose={() => setOpen(null)} onSeek={seek} />
    </div>
  )
}
