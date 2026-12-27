import { useEffect, useRef, useState, type ReactNode } from "react";
import { SEVERITY_LABEL } from "../lib/severity.ts";
import type { Severity } from "../lib/types.ts";

const icons = {
  pin: "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  bell: "M5.5 10a6.5 6.5 0 0 1 13 0c0 4 1.8 5 2 7h-17c.2-2 2-3 2-7ZM10 20a2.5 2.5 0 0 0 4 0M12 2v1.5",
  sliders: "M3 7h4m5 0h9M3 17h9m5 0h4M12 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM17 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z",
  down: "m6 9 6 6 6-6",
  close: "m6 6 12 12M18 6 6 18",
  wind: "M2 8h10a3 3 0 1 0-3-3M2 12h17a3 3 0 1 0-3-3M5 16h9a3 3 0 1 1-3 3",
  drop: "M12 2C10 6 5 10 5 15a7 7 0 1 0 14 0c0-5-5-9-7-13ZM9 15q0 2 2 3",
  leaf: "M5 18C-1 6 12 6 20 2c1 8 1 21-13 17M3 22 15 10",
  edit: "m16 5 3 3m-15 9L18 3a2.1 2.1 0 0 1 3 3L7 20l-4 1Z",
  home: "M2 11 12 2l10 9M5 9v12h14V9M10 21v-7h4v7",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6",
};

export function Icon({ name, size = 19 }: { name: keyof typeof icons; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
      <path d={icons[name]} />
    </svg>
  );
}

export function Level({ severity }: { severity: Severity }) {
  return <span className={`level level-${severity}`}>{SEVERITY_LABEL[severity]}</span>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block font-semibold">{label}</span>
      {children}
    </label>
  );
}

export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="dialog-title" onCancel={close} onClick={(e) => {
      if (e.target === e.currentTarget) close();
    }}>
      <div className="flex max-h-[90dvh] flex-col">
        <div className="flex items-center justify-between border-b border-line px-5 py-3 sm:px-7">
          <h2 id="dialog-title" className="font-display text-2xl">{title}</h2>
          <button aria-label="Close" className="icon-button" onClick={close}><Icon name="close" size={22} /></button>
        </div>
        <div className="space-y-5 overflow-y-auto overscroll-contain p-5 sm:p-7">{children}</div>
      </div>
    </dialog>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Copied");
      window.setTimeout(() => setMessage(""), 2000);
    } catch {
      setMessage("Copy the text below.");
    }
  }
  return (
    <>
      <button className="button secondary" onClick={copy} aria-live="polite">
        {message || label}
      </button>
      {message && message !== "Copied" && (
        <textarea className="control w-full" aria-label={label} readOnly onFocus={e => e.target.select()} value={text} />
      )}
    </>
  );
}
