import { useState } from "react"
import { toast } from "sonner"
import { Loader2 } from "lucide-react"
import { api, type Result } from "@/lib/api"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"

type Props = { jobId: string; skillText: string; result: Result; onResult: (r: Result, skillText: string) => void; children: React.ReactNode }

/** The rules file, editable; re-assessing reuses the cached tracking so it takes a second. */
export function SkillSheet({ jobId, skillText, result, onResult, children }: Props) {
  const [text, setText] = useState(skillText)
  const [busy, setBusy] = useState(false)
  const reassess = async () => {
    setBusy(true)
    try {
      const r = await api.reassess(jobId, text)
      onResult(r, text)
      toast.success("Re-assessed with the edited rules (tracking reused)")
    } catch (err) { toast.error((err as Error).message, { duration: 8000 }) } finally { setBusy(false) }
  }
  const reset = async () => { const s = await api.skill(); setText(s.text); toast("Saved rules restored; re-assess to apply") }
  return (
    <Sheet>
      <SheetTrigger asChild>{children}</SheetTrigger>
      <SheetContent className="flex w-full flex-col sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>The rules behind this check</SheetTitle>
          <SheetDescription>Each rule cites its reference pages. Thresholds marked <em>app_assumption</em> are ours because the document gives no number; <em>document</em> ones come from the text. Edit and re-assess to see the effect on this video.</SheetDescription>
        </SheetHeader>
        <div className="flex flex-wrap gap-1 px-4">
          {result.assumptions.map((a) => (
            <Badge key={`${a.rule_id}.${a.parameter}`} variant="secondary" className="font-mono text-[10px] font-normal" title={a.note ?? undefined}>{a.rule_id}.{a.parameter}={JSON.stringify(a.value)}</Badge>
          ))}
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false}
          className="mx-4 min-h-0 flex-1 resize-none rounded-md border bg-muted/30 p-3 font-mono text-xs leading-relaxed outline-none focus:ring-1 focus:ring-ring" />
        <div className="flex gap-2 px-4 pb-4">
          <Button onClick={reassess} disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />} Re-assess with these rules</Button>
          <Button variant="outline" onClick={reset} disabled={busy}>Reset</Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
