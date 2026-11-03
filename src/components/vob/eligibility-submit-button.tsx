"use client";

import { useFormStatus } from "react-dom";

export function EligibilitySubmitButton({
  intent,
  idle,
  pendingLabel,
  formAction,
  tone,
}: {
  intent: "draft" | "complete";
  idle: string;
  pendingLabel: string;
  formAction: (formData: FormData) => void | Promise<void>;
  tone: "primary" | "secondary";
}) {
  const status = useFormStatus();
  const submittedIntent = status.data?.get("intent");
  const thisPending = status.pending && submittedIntent === intent;
  const className =
    tone === "primary"
      ? "inline-flex rounded-md bg-[#0c2340] px-3 py-2 text-sm font-medium text-white hover:bg-[#16365c] disabled:cursor-wait disabled:opacity-60"
      : "inline-flex rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60";

  return (
    <button
      type="submit"
      name="intent"
      value={intent}
      formAction={formAction}
      disabled={status.pending}
      aria-disabled={status.pending}
      className={className}
    >
      {thisPending ? pendingLabel : idle}
    </button>
  );
}
