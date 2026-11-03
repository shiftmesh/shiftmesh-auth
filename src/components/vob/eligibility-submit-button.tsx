"use client";

import { useFormStatus } from "react-dom";

export function EligibilitySubmitButton({
  idle,
  pendingLabel,
  formAction,
  tone,
}: {
  idle: string;
  pendingLabel: string;
  formAction: (formData: FormData) => void | Promise<void>;
  tone: "primary" | "secondary";
}) {
  const status = useFormStatus();
  // The button has no name or value. React uses the name to identify a function
  // formAction, and a custom name is overridden. The formAction prop selects
  // the server action, so the surrounding fields stay in the submitted form.
  const thisPending = status.pending && status.action === formAction;
  const className =
    tone === "primary"
      ? "inline-flex rounded-md bg-[#0c2340] px-3 py-2 text-sm font-medium text-white hover:bg-[#16365c] disabled:cursor-wait disabled:opacity-60"
      : "inline-flex rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60";

  return (
    <button
      type="submit"
      formAction={formAction}
      disabled={status.pending}
      aria-disabled={status.pending}
      className={className}
    >
      {thisPending ? pendingLabel : idle}
    </button>
  );
}
