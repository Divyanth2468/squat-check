import { Check, HelpCircle, X } from "lucide-react"
import type { Finding, Result, Verdict } from "@/lib/api"
import { VERDICT_LABEL } from "@/lib/api"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

const CELL: Record<Verdict, string> = {
  meets: "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/35",
  does_not_meet: "bg-red-500/20 text-red-600 dark:text-red-400 hover:bg-red-500/35",
  cannot_assess: "bg-amber-500/20 text-amber-700 dark:text-amber-400 hover:bg-amber-500/35",
}
const ICON: Record<Verdict, React.ReactNode> = { meets: <Check className="size-4" />, does_not_meet: <X className="size-4" />, cannot_assess: <HelpCircle className="size-4" /> }

/** Rules × reps at a glance; a click opens that finding and jumps the video to its moment. */
export function RepRuleMatrix({ result, activeRep, onPick }: { result: Result; activeRep: number | null; onPick: (f: Finding) => void }) {
  const reps = result.reps
  const rules: { id: string; title: string }[] = []
  for (const f of result.findings) if (f.rep !== null && !rules.some((r) => r.id === f.rule_id)) rules.push({ id: f.rule_id, title: f.title })
  if (!reps.length || !rules.length) return null
  const cell = (ruleId: string, rep: number) => result.findings.find((f) => f.rep === rep && f.rule_id === ruleId)
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-1 text-sm">
        <thead>
          <tr>
            <th className="text-left text-xs font-medium text-muted-foreground">Rule</th>
            {reps.map((r) => <th key={r.index} className={cn("w-14 text-center text-xs font-medium", r.index === activeRep ? "text-foreground" : "text-muted-foreground")}>Rep {r.index}</th>)}
          </tr>
        </thead>
        <tbody>
          {rules.map((rule) => (
            <tr key={rule.id}>
              <td className="pr-2 text-xs leading-tight">{rule.title}</td>
              {reps.map((r) => {
                const f = cell(rule.id, r.index)
                if (!f) return <td key={r.index} />
                return (
                  <td key={r.index} className="text-center">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button onClick={() => onPick(f)} className={cn("mx-auto flex size-8 items-center justify-center rounded-md transition-colors", CELL[f.result], r.index === activeRep && "ring-1 ring-ring")} aria-label={`${rule.title}, rep ${r.index}: ${VERDICT_LABEL[f.result]}`}>
                          {ICON[f.result]}
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>
                        <div className="font-medium">{VERDICT_LABEL[f.result]}</div>
                        {f.measurement && <div className="text-xs">{f.measurement.value.toFixed(2)} {f.measurement.unit}</div>}
                        {f.t != null && <div className="text-xs opacity-70">at {f.t.toFixed(2)} s · click to see</div>}
                      </TooltipContent>
                    </Tooltip>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
