import type { Check } from "@/lib/setup";
import { Panel } from "./ui";

/** Shown on the overview until every required piece is set up. */
export function SetupChecklist({ checks }: { checks: Check[] }) {
  const missingRequired = checks.filter((c) => c.required && !c.ok);
  const missingOptional = checks.filter((c) => !c.required && !c.ok);
  if (!missingRequired.length && !missingOptional.length) return null;
  return (
    <Panel title={missingRequired.length ? "Finish setting up the site" : "Optional extras"} className="mb-6">
      <ul className="flex flex-col divide-y divide-line">
        {[...missingRequired, ...missingOptional, ...checks.filter((c) => c.ok)].map((c) => (
          <li key={c.key} className="flex gap-3 py-3 text-sm">
            <span aria-hidden="true" className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-xs font-bold ${c.ok ? "bg-[#e3f1e8] text-[#1c5a35]" : c.required ? "bg-[#fdecec] text-[#8a1c1c]" : "bg-ivory text-muted"}`}>
              {c.ok ? "✓" : c.required ? "!" : "–"}
            </span>
            <div className="min-w-0">
              <p>
                <strong>{c.label}</strong> <span className="text-muted">— {c.detail}</span>
                <span className="sr-only">{c.ok ? " (done)" : c.required ? " (needed)" : " (optional)"}</span>
              </p>
              {!c.ok && c.fix && <p className="text-muted">{c.fix}</p>}
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
