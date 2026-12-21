import { ANSWER_SECONDS, answerSecondsLabel } from "@/lib/theme";

/** The countdown rule's picker, shared by the host controls, the Studio and Settings. */
export function AnswerSecondsSelect({
  value,
  onChange,
  disabled = false,
}: {
  value: number;
  onChange: (seconds: number) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-slate-300" title="Shown on the TV and phones. You still lock the answers yourself.">
      Answer countdown
      <select
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="rounded-lg border border-line bg-stage px-2 py-1 text-sm text-white focus:border-[var(--wtq-accent)] focus:outline-none disabled:opacity-50"
      >
        {ANSWER_SECONDS.map((s) => (
          <option key={s} value={s}>
            {answerSecondsLabel(s)}
          </option>
        ))}
      </select>
    </label>
  );
}
