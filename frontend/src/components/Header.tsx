import { useTheme } from "next-themes"
import { Dumbbell, Moon, RotateCcw, Sun } from "lucide-react"
import { Button } from "@/components/ui/button"

export function Header({ showReset, onReset }: { showReset: boolean; onReset: () => void }) {
  const { resolvedTheme, setTheme } = useTheme()
  return (
    <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Dumbbell className="size-5" /></div>
          <div>
            <div className="text-base font-semibold leading-tight">Squat Check</div>
            <div className="text-xs text-muted-foreground">Side-view barbell squats, checked rep by rep against the reference document</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {showReset && (
            <Button variant="outline" size="sm" onClick={onReset}><RotateCcw className="size-4" /> Check another video</Button>
          )}
          <Button variant="ghost" size="icon" aria-label="Toggle theme" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
            {resolvedTheme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </Button>
        </div>
      </div>
    </header>
  )
}
