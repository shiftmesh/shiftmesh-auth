import type {
  AuthorizationStatus,
  DocumentStatus,
  VobStatus,
} from "@/types/patient";

const TONE_CLASS = {
  neutral: "border-slate-200 bg-slate-50 text-slate-700",
  positive: "border-teal-200 bg-teal-50 text-teal-900",
  warning: "border-amber-300 bg-amber-50 text-amber-900",
  attention: "border-sky-200 bg-sky-50 text-sky-900",
  negative: "border-red-300 bg-red-50 text-red-800",
  urgent: "border-orange-300 bg-orange-50 text-orange-900",
} as const;

type BadgeTone = keyof typeof TONE_CLASS;

export function vobBadgeTone(status: VobStatus): BadgeTone {
  switch (status) {
    case "Verified":
      return "positive";
    case "In Progress":
      return "attention";
    case "Unable to Verify":
      return "negative";
    default:
      return "neutral";
  }
}

export function authorizationBadgeTone(status: AuthorizationStatus): BadgeTone {
  switch (status) {
    case "Approved":
      return "positive";
    case "Partially Approved":
    case "Submitted":
    case "Ready for Submission":
      return "attention";
    case "Documentation Required":
    case "Additional Information Requested":
      return "warning";
    case "Denied":
      return "negative";
    default:
      return "neutral";
  }
}

export function documentBadgeTone(status: DocumentStatus): BadgeTone {
  switch (status) {
    case "Received":
      return "positive";
    case "Needs Review":
      return "warning";
    case "Missing":
      return "negative";
    default:
      return "neutral";
  }
}

export function OperationalBadge({
  label,
  tone,
}: {
  label: string;
  tone: BadgeTone;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[13px] font-semibold ${TONE_CLASS[tone]}`}
    >
      {label}
    </span>
  );
}
