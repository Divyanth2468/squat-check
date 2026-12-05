import { Play } from "lucide-react"
import type { Finding } from "@/lib/api"
import { fmt } from "@/lib/api"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { BasisChip, VerdictBadge } from "@/components/FindingsPanel"

export function FindingSheet({ finding, onClose, onSeek }: { finding: Finding | null; onClose: () => void; onSeek: (t: number) => void }) {
  const f = finding
  return (
    <Sheet open={f !== null} onOpenChange={(o) => { if (!o) onClose() }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {f && (
          <>
            <SheetHeader>
              <div className="flex flex-wrap items-center gap-2"><VerdictBadge v={f.result} />{f.rep !== null && <Badge variant="secondary">Rep {f.rep}</Badge>}<Badge variant="outline">ref p{f.pages.join(", p")}</Badge></div>
              <SheetTitle>{f.title}</SheetTitle>
              <SheetDescription>{f.feedback}</SheetDescription>
            </SheetHeader>
            <div className="space-y-4 px-4 pb-6 text-sm">
              {f.measurement && (
                <div className="rounded-lg border bg-muted/30 p-3">
                  <div className="text-xs text-muted-foreground">Measured</div>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-2xl font-semibold tabular-nums">{fmt(f.measurement.value)}</span>
                    <span className="text-muted-foreground">{f.measurement.unit}</span>
                    <BasisChip basis={f.measurement.basis} />
                    {f.t != null && <Badge variant="secondary" className="font-normal">at {f.t.toFixed(2)} s</Badge>}
                  </div>
                </div>
              )}
              <div>
                <div className="mb-1 font-medium">How it was decided</div>
                <p className="text-muted-foreground">{f.explanation}</p>
                {f.uncertainty && <p className="mt-1 text-amber-700 dark:text-amber-400">Uncertainty: {f.uncertainty}.</p>}
              </div>
              <Separator />
              <div>
                <div className="mb-1 font-medium">From the document</div>
                <div className="space-y-2">
                  {f.sources.map((s, i) => (
                    <blockquote key={i} className="border-l-2 pl-3 text-muted-foreground"><span className="mr-1 text-xs font-medium text-foreground">p{s.page}</span>“{s.quote}”</blockquote>
                  ))}
                </div>
              </div>
              {f.t != null && <Button onClick={() => { onSeek(f.t!); onClose() }}><Play className="size-4" /> Show this moment on the video</Button>}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
