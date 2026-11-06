import { PA_QUEUE_HREF } from "@/lib/prior-authorization/navigation";

/**
 * Sample Reports and Action Queue rows do not carry a live case code.
 * A missing or non-canonical code opens the work queue instead of a workspace.
 */

export const VOB_WORK_QUEUE_HREF = "/vob";

const VOB_CASE_CODE = /^VOB-[0-9]+$/;

export function vobDestination(vobCode: string | null | undefined) {
  if (typeof vobCode === "string" && VOB_CASE_CODE.test(vobCode)) {
    return `/vob/${vobCode}`;
  }
  return VOB_WORK_QUEUE_HREF;
}

export function caseLinkLabel(href: string, caseLabel: string) {
  if (href === VOB_WORK_QUEUE_HREF) {
    return "VOB queue";
  }
  if (href === PA_QUEUE_HREF) {
    return "Prior authorization queue";
  }
  return caseLabel;
}
