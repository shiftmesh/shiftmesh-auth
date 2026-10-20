"use client";

import { useFormStatus } from "react-dom";

export function StartVerificationButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-disabled={pending}
      className="inline-flex rounded-md bg-[#0c2340] px-3 py-1.5 text-sm font-medium whitespace-nowrap text-white hover:bg-[#16365c] disabled:cursor-wait disabled:opacity-60"
    >
      {pending ? "Starting…" : "Start Verification"}
    </button>
  );
}
