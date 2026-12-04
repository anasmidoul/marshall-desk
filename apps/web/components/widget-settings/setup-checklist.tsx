import { CheckIcon } from "lucide-react";

import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Eyebrow } from "@/components/ui/eyebrow";
import { cn } from "@/lib/utils";

export type SetupStep = {
  label: string;
  /** What doing it takes, in a few words. */
  hint: string;
  done: boolean;
  /** The id of the section that completes this step. */
  target: string;
};

/**
 * "Get your widget live": the three steps between sign-up and a working
 * widget. The next one to do is highlighted. Hidden once every step is done.
 */
export function SetupChecklist({ steps }: { steps: SetupStep[] }) {
  const next = steps.find((step) => !step.done);
  if (!next) return null;
  return (
    <Card role="region" aria-labelledby="setup-checklist-title">
      <CardHeader>
        <Eyebrow>
          {steps.filter((step) => step.done).length} of {steps.length} done
        </Eyebrow>
        <CardTitle id="setup-checklist-title">Get your widget live</CardTitle>
      </CardHeader>
      <ol className="grid gap-1 px-2 @2xl/settings:grid-cols-3">
        {steps.map((step, index) => (
          <li key={step.target}>
            <a
              href={`#${step.target}`}
              aria-current={step === next ? "step" : undefined}
              className="flex h-full items-start gap-3 rounded-lg px-3 py-2.5 outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=step]:bg-primary-soft"
            >
              <span
                aria-hidden
                className={cn(
                  "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md text-xs tabular-nums",
                  step.done
                    ? "bg-primary text-primary-foreground"
                    : step === next
                      ? "border border-primary text-primary-text"
                      : "border border-foreground/20 text-muted-foreground",
                )}
              >
                {step.done ? (
                  <CheckIcon className="size-3.5" strokeWidth={3} />
                ) : (
                  index + 1
                )}
              </span>
              <span className="flex min-w-0 flex-col">
                <span
                  className={cn(
                    "font-medium",
                    step.done && "text-muted-foreground line-through",
                  )}
                >
                  {step.label}
                </span>
                <span className="text-muted-foreground">{step.hint}</span>
              </span>
              <span className="sr-only">
                {step.done ? "(done)" : "(to do)"}
              </span>
            </a>
          </li>
        ))}
      </ol>
    </Card>
  );
}
