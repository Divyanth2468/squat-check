import { ChevronRight } from "lucide-react"
import type { Finding, Result, Verdict } from "@/lib/api"
import { VERDICT_LABEL, fmt } from "@/lib/api"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { cn } from "@/lib/utils"

export const BADGE: Record<Verdict, string> = {
  meets: "border-emerald-500/30 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  does_not_meet: "border-red-500/30 bg-red-500/15 text-red-600 dark:text-red-400",
  cannot_assess: "border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-400",
}
const BORDER: Record<Verdict, string> = { meets: "border-l-emerald-500", does_not_meet: "border-l-red-500", cannot_assess: "border-l-amber-500" }

export function VerdictBadge({ v, className }: { v: Verdict; className?: string }) {
  return <Badge variant="outline" className={cn(BADGE[v], className)}>{VERDICT_LABEL[v]}</Badge>
}

export function BasisChip({ basis }: { basis: "observed" | "estimated" }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="outline" className={cn("font-normal", basis === "observed" ? "text-emerald-600 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")}>{basis}</Badge>
      </TooltipTrigger>
      <TooltipContent>{basis === "observed" ? "Every landmark used was confidently visible." : "At least one landmark used was low-confidence or a proxy."}</TooltipContent>
    </Tooltip>
  )
}

type Props = { result: Result; activeRep: number | null; onSelectRep: (i: number) => void; onOpen: (f: Finding) => void }

export function FindingsPanel({ result, activeRep, onSelectRep, onOpen }: Props) {
  const own = result.findings.filter((f) => f.rep === activeRep)
  const notSide = result.findings.filter((f) => f.rep === null)
  const groups: { key: Verdict; title: string; items: Finding[] }[] = [
    { key: "does_not_meet", title: "Needs work", items: own.filter((f) => f.result === "does_not_meet") },
    { key: "cannot_assess", title: "Can't tell from this video", items: own.filter((f) => f.result === "cannot_assess") },
    { key: "meets", title: "Looks good", items: own.filter((f) => f.result === "meets") },
  ]
  return (
    <div className="space-y-4">
      {result.reps.length > 0 && (
        <Tabs value={String(activeRep)} onValueChange={(v) => onSelectRep(Number(v))}>
          <TabsList>
            {result.reps.map((r) => {
              const c = result.summary.per_rep.find((p) => p.rep === r.index)
              return <TabsTrigger key={r.index} value={String(r.index)}>Rep {r.index}{c && c.does_not_meet > 0 && <span className="ml-1 rounded-full bg-red-500/20 px-1.5 text-[10px] text-red-600 dark:text-red-400">{c.does_not_meet}</span>}</TabsTrigger>
            })}
          </TabsList>
        </Tabs>
      )}
      {groups.map((g) => (g.items.length || g.key === "cannot_assess") && (
        <section key={g.key} className="space-y-2">
          <div className="flex items-center gap-2 text-sm">
            <VerdictBadge v={g.key} /><span className="text-muted-foreground">{g.items.length}{g.key === "cannot_assess" && notSide.length ? ` here · ${notSide.length} need another camera angle` : ""}</span>
          </div>
          {g.items.map((f) => (
            <button key={f.rule_id} onClick={() => onOpen(f)} className={cn("w-full rounded-lg border border-l-4 bg-card p-3 text-left transition-colors hover:bg-accent/60", BORDER[f.result])}>
              <div className="flex items-start justify-between gap-2">
                <span className="font-medium leading-snug">{f.title}</span>
                <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {f.t != null && <Badge variant="secondary" className="font-normal tabular-nums">{f.t.toFixed(2)} s</Badge>}
                {f.measurement && <Badge variant="secondary" className="font-normal tabular-nums">{fmt(f.measurement.value)} {f.measurement.unit}</Badge>}
                {f.measurement && <BasisChip basis={f.measurement.basis} />}
                <Badge variant="outline" className="font-normal">ref p{f.pages.join(", p")}</Badge>
              </div>
              <p className="mt-1.5 text-sm text-muted-foreground">{f.feedback}</p>
            </button>
          ))}
          {g.key === "cannot_assess" && notSide.length > 0 && (
            <Accordion type="single" collapsible>
              <AccordionItem value="na" className="border-none">
                <AccordionTrigger className="py-2 text-xs text-muted-foreground">{notSide.length} rules in the document cannot be judged from a side view</AccordionTrigger>
                <AccordionContent className="space-y-2">
                  {notSide.map((f) => (
                    <div key={f.rule_id} className="rounded-md border border-dashed p-2 text-sm">
                      <div className="flex items-center gap-2"><span className="font-medium">{f.title}</span><Badge variant="outline" className="font-normal">ref p{f.pages.join(", p")}</Badge></div>
                      <p className="text-xs text-muted-foreground">{f.feedback}</p>
                    </div>
                  ))}
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          )}
        </section>
      ))}
    </div>
  )
}
