import type { ReactNode } from "react";
import { OperationalBadge } from "@/components/patients/operational-badge";

export const settingsInputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-[15px] text-slate-900 shadow-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200";

export function SettingsSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-24 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      <header className="mb-5">
        <h2 id={`${id}-title`} className="text-lg font-semibold text-slate-900">
          {title}
        </h2>
        <p className="mt-1 max-w-3xl text-[15px] text-slate-600">{description}</p>
      </header>
      {children}
    </section>
  );
}

export function SettingsField({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-slate-800">
        {label}
      </label>
      {hint ? <p className="mt-1 text-sm text-slate-500">{hint}</p> : null}
      <div className="mt-2">{children}</div>
    </div>
  );
}

export function SettingsSelect({
  id,
  label,
  hint,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  options: readonly { value: string; label: string }[] | readonly string[];
  onChange: (value: string) => void;
}) {
  return (
    <SettingsField id={id} label={label} hint={hint}>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={settingsInputClass}
      >
        {options.map((option) => {
          const optionValue = typeof option === "string" ? option : option.value;
          const optionLabel = typeof option === "string" ? option : option.label;
          return (
            <option key={optionValue} value={optionValue}>
              {optionLabel}
            </option>
          );
        })}
      </select>
    </SettingsField>
  );
}

export function SettingsNumberField({
  id,
  label,
  hint,
  value,
  min,
  max,
  suffix,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  suffix?: string;
  onChange: (value: number) => void;
}) {
  return (
    <SettingsField id={id} label={label} hint={hint}>
      <div className="flex items-center gap-3">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={value}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (!Number.isFinite(next)) {
              return;
            }
            onChange(Math.min(max, Math.max(min, Math.trunc(next))));
          }}
          className={`${settingsInputClass} max-w-28`}
        />
        {suffix ? <span className="text-sm text-slate-600">{suffix}</span> : null}
      </div>
    </SettingsField>
  );
}

export function ToggleRow({
  id,
  label,
  description,
  checked,
  disabled = false,
  onChange,
  notice,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  notice?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-6 border-b border-slate-100 py-4 last:border-b-0">
      <div className="min-w-0">
        <p id={`${id}-label`} className="text-[15px] font-medium text-slate-900">
          {label}
        </p>
        <p id={`${id}-description`} className="mt-1 text-sm text-slate-600">
          {description}
        </p>
        {notice ? (
          <p className="mt-2 text-sm font-medium text-amber-900" role="status">
            {notice}
          </p>
        ) : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-description`}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={
          checked
            ? "relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full bg-[#0c2340] px-0.5 transition focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2 disabled:opacity-40"
            : "relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full bg-slate-300 px-0.5 transition focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2 disabled:opacity-40"
        }
      >
        <span
          aria-hidden="true"
          className={
            checked
              ? "inline-block h-5 w-5 translate-x-5 rounded-full bg-white shadow-sm transition"
              : "inline-block h-5 w-5 translate-x-0 rounded-full bg-white shadow-sm transition"
          }
        />
        <span className="sr-only">{checked ? "On" : "Off"}</span>
      </button>
    </div>
  );
}

export function LockedRule({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="rounded-lg border border-sky-200 border-l-4 border-l-sky-600 bg-sky-50 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[15px] font-semibold text-slate-900">{title}</p>
        <OperationalBadge label="Always on" tone="attention" />
      </div>
      <p className="mt-1 text-sm text-slate-700">{detail}</p>
    </div>
  );
}
