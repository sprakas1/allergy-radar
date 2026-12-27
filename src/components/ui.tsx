import type { ReactNode } from "react";
import type { Severity } from "../lib/types.ts";
import { SEVERITY_LABEL } from "../lib/severity.ts";

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <span
      className={`severity-${severity} inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-wide uppercase`}
    >
      {SEVERITY_LABEL[severity]}
    </span>
  );
}

export function Card({
  children,
  className = "",
  as: Tag = "section",
}: {
  children: ReactNode;
  className?: string;
  as?: "section" | "div" | "aside";
}) {
  return (
    <Tag className={`rounded-2xl border border-line bg-card p-5 shadow-[0_1px_0_rgba(28,25,21,0.04)] ${className}`}>
      {children}
    </Tag>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-ink-soft">{label}</span>
      {children}
    </label>
  );
}
