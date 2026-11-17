import type { QuizStatus } from "@/lib/types";

const CHIP_STYLES: Record<QuizStatus, string> = {
  DRAFT: "border-amber-400/40 bg-amber-400/10 text-amber-300",
  GENERATING: "border-blue-400/40 bg-blue-400/10 text-blue-300",
  PUBLISHED: "border-green-400/40 bg-green-400/10 text-green-300",
  ARCHIVED: "border-slate-500/40 bg-slate-500/10 text-slate-400",
};

export function StatusChip({ status }: { status: QuizStatus }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-bold tracking-wider ${CHIP_STYLES[status]}`}
    >
      {status === "GENERATING" && (
        <span className="pulse-dot inline-block h-1.5 w-1.5 rounded-full bg-blue-300" aria-hidden />
      )}
      {status}
    </span>
  );
}
