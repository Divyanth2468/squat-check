import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { api, upload, type JobStatus, type Measurements, type Result } from "@/lib/api"
import { Header } from "@/components/Header"
import { UploadCard } from "@/components/UploadCard"
import { ResultView } from "@/components/ResultView"

export type Phase = { kind: "idle" } | { kind: "working"; stage: JobStatus["stage"] | "uploading"; progress: number; message: string } | { kind: "done" }

export type Session = { jobId: string; measurements: Measurements; result: Result; skillText: string }

export default function App() {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" })
  const [session, setSession] = useState<Session | null>(null)
  const pollTimer = useRef<number | null>(null)

  useEffect(() => () => { if (pollTimer.current) window.clearTimeout(pollTimer.current) }, [])

  // A finished job can be reopened from its link (?job=<id>) while the server still holds it.
  useEffect(() => {
    const jobId = new URLSearchParams(window.location.search).get("job")
    if (!jobId) return
    Promise.all([api.measurements(jobId), api.result(jobId), api.skill()])
      .then(([measurements, result, skill]) => { setSession({ jobId, measurements, result, skillText: skill.text }); setPhase({ kind: "done" }) })
      .catch((err: Error) => toast.error(`Could not reopen job ${jobId}: ${err.message}`))
  }, [])

  const analyse = useCallback(async (file: File) => {
    setSession(null)
    setPhase({ kind: "working", stage: "uploading", progress: 0, message: "Sending the file to the server" })
    let jobId: string
    try {
      jobId = await upload(file, (f) => setPhase({ kind: "working", stage: "uploading", progress: f * 0.1, message: `${Math.round(f * 100)} % sent` }))
    } catch (err) {
      toast.error((err as Error).message)
      setPhase({ kind: "idle" })
      return
    }
    const poll = async () => {
      let job: JobStatus
      try { job = await api.status(jobId) } catch (err) { toast.error((err as Error).message); setPhase({ kind: "idle" }); return }
      if (job.stage === "error") { toast.error(job.error || job.message, { duration: 10000 }); setPhase({ kind: "idle" }); return }
      setPhase({ kind: "working", stage: job.stage, progress: job.stage === "done" ? 1 : job.progress, message: job.message })
      if (job.stage === "done") {
        try {
          const [measurements, result, skill] = await Promise.all([api.measurements(jobId), api.result(jobId), api.skill()])
          setSession({ jobId, measurements, result, skillText: skill.text })
          setPhase({ kind: "done" })
          window.history.replaceState(null, "", `?job=${jobId}`)
        } catch (err) { toast.error((err as Error).message); setPhase({ kind: "idle" }) }
        return
      }
      pollTimer.current = window.setTimeout(poll, 700)
    }
    poll()
  }, [])

  const reset = useCallback(() => { setSession(null); setPhase({ kind: "idle" }); window.history.replaceState(null, "", window.location.pathname); window.scrollTo({ top: 0, behavior: "smooth" }) }, [])

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Header showReset={session !== null} onReset={reset} />
      <main className="mx-auto max-w-7xl space-y-6 px-4 pb-16 pt-6">
        {session === null && <UploadCard phase={phase} onAnalyse={analyse} />}
        {session && <ResultView session={session} onResultChange={(result, skillText) => setSession({ ...session, result, skillText })} />}
      </main>
    </div>
  )
}
