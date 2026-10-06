"use client";

import { useEffect, useId, useState } from "react";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { OperationalBadge } from "@/components/patients/operational-badge";
import {
  INTEGRATION_PLACEHOLDERS,
  OWNER_OPTIONS,
  PROTOTYPE_ROLES,
  PROTOTYPE_SETTINGS_DEFAULTS,
  SECURITY_CONTROLS,
  SETTINGS_SECTIONS,
  TIME_ZONE_OPTIONS,
  UNABLE_TO_VERIFY_OPTIONS,
  VOB_FOLLOW_UP_OPTIONS,
} from "@/data/settings";
import type {
  NotificationPreferenceKey,
  PrototypeSettingsDraft,
  SettingsSectionId,
} from "@/types/settings";
import {
  LockedRule,
  SettingsField,
  SettingsNumberField,
  SettingsSection,
  SettingsSelect,
  ToggleRow,
  settingsInputClass,
} from "@/components/settings/settings-ui";

const NOTIFICATION_FIELDS: {
  key: NotificationPreferenceKey;
  label: string;
  description: string;
}[] = [
  {
    key: "inApp",
    label: "In-app notifications",
    description:
      "Show operational alerts inside ShiftMesh Auth. SMS and email are not available.",
  },
  {
    key: "critical",
    label: "Critical action alerts",
    description: "Surface critical items from the action queue inside the app.",
  },
  {
    key: "overdue",
    label: "Overdue action alerts",
    description: "Surface follow-up and queue items that are past due.",
  },
  {
    key: "expiration",
    label: "Expiration alerts",
    description: "Surface upcoming, high, urgent, and expired authorization alerts.",
  },
  {
    key: "lowUnit",
    label: "Low-unit alerts",
    description: "Surface cases at or below the low-unit threshold.",
  },
  {
    key: "additionalInformation",
    label: "Additional-information-request alerts",
    description: "Surface payer requests for more documentation.",
  },
  {
    key: "denial",
    label: "Denial alerts",
    description: "Surface denied authorizations for staff review. Appeals are not submitted from here.",
  },
];

function draftsMatch(left: PrototypeSettingsDraft, right: PrototypeSettingsDraft) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function expirationOrderWarning(draft: PrototypeSettingsDraft) {
  if (draft.upcomingDays > draft.highDays && draft.highDays > draft.urgentDays) {
    return null;
  }
  return "These preview thresholds are out of order. Upcoming should be farther out than High, and High farther out than Urgent. The prior authorization workspace still uses 14, 7, and 3 days.";
}

export function SettingsCenter() {
  const [draft, setDraft] = useState<PrototypeSettingsDraft>(PROTOTYPE_SETTINGS_DEFAULTS);
  const [activeSection, setActiveSection] = useState<SettingsSectionId>("organization");
  const [previewNote, setPreviewNote] = useState("");
  const statusId = useId();
  const dirty = !draftsMatch(draft, PROTOTYPE_SETTINGS_DEFAULTS);

  useEffect(() => {
    const nodes = SETTINGS_SECTIONS.map((section) => document.getElementById(section.id)).filter(
      (node): node is HTMLElement => node instanceof HTMLElement,
    );
    if (nodes.length === 0) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((left, right) => right.intersectionRatio - left.intersectionRatio)[0];
        const id = visible?.target.id;
        if (id && SETTINGS_SECTIONS.some((section) => section.id === id)) {
          setActiveSection(id as SettingsSectionId);
        }
      },
      { rootMargin: "-15% 0px -55% 0px", threshold: [0.15, 0.4, 0.7] },
    );

    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, []);

  function updateDraft<K extends keyof PrototypeSettingsDraft>(
    key: K,
    value: PrototypeSettingsDraft[K],
  ) {
    setDraft((current) => ({ ...current, [key]: value }));
    setPreviewNote("Prototype preview updated. Nothing was saved.");
  }

  function updateNotification(key: NotificationPreferenceKey, value: boolean) {
    setDraft((current) => ({
      ...current,
      notifications: { ...current.notifications, [key]: value },
    }));
    setPreviewNote("Prototype preview updated. Nothing was saved.");
  }

  function restoreDefaults() {
    setDraft(PROTOTYPE_SETTINGS_DEFAULTS);
    setPreviewNote("Prototype defaults restored on this screen. Nothing was saved.");
  }

  const expirationWarning = expirationOrderWarning(draft);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-5 border-b border-slate-200 pb-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
              Administration
            </p>
            <h1 className="mt-1.5 text-3xl leading-tight font-semibold tracking-tight text-slate-900">
              Settings
            </h1>
            <p className="mt-2 max-w-3xl text-[15px] leading-6 text-slate-600">
              Operational configuration for administrators. Review organization defaults,
              workflow rules, notifications, roles, and future connections.
            </p>
            <p className="mt-3 text-sm text-slate-500">
              Prototype settings · Not saved · Fictional demo data · No real PHI
            </p>
          </div>
          <button
            type="button"
            onClick={restoreDefaults}
            disabled={!dirty}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium text-slate-800 shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
          >
            Restore prototype defaults
          </button>
        </div>
      </header>

      <div
        className="rounded-lg border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50 px-4 py-3 text-[15px] text-amber-950"
        role="note"
      >
        These controls are a visual prototype. Changes stay on this screen until you
        refresh or restore defaults. They are not stored, and they do not change
        Dashboard, Patients, VOB, Prior Authorizations, Action Queue, or Reports.
      </div>

      {dirty ? (
        <p
          className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 shadow-sm"
          role="status"
        >
          Showing an unsaved prototype preview. Leave or refresh this page to discard it.
          Operational workflows still use their existing rules.
        </p>
      ) : null}
      <p id={statusId} className="sr-only" aria-live="polite">
        {previewNote}
      </p>

      <div className="grid items-start gap-8 xl:grid-cols-[15rem_minmax(0,1fr)]">
        <nav
          aria-label="Settings sections"
          className="flex flex-wrap gap-2 xl:sticky xl:top-0 xl:flex-col xl:gap-1"
        >
          {SETTINGS_SECTIONS.map((section) => {
            const selected = section.id === activeSection;
            return (
              <a
                key={section.id}
                href={`#${section.id}`}
                aria-current={selected ? "true" : undefined}
                className={
                  selected
                    ? "rounded-full bg-[#0c2340] px-3 py-1.5 text-sm font-medium text-white xl:rounded-md"
                    : "rounded-full border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50 xl:rounded-md xl:border-transparent xl:bg-transparent"
                }
              >
                {section.label}
              </a>
            );
          })}
        </nav>

        <div className="flex min-w-0 flex-col gap-6">
          <SettingsSection
            id="organization"
            title="Organization"
            description="Prototype settings for the fictional demo organization. Editing these fields does not rename the workspace or reassign existing cases."
          >
            <div className="mb-5">
              <OperationalBadge label="Prototype settings" tone="warning" />
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <SettingsField
                id="organization-name"
                label="Organization Name"
                hint="Fictional legal-style name used only in this preview."
              >
                <input
                  id="organization-name"
                  value={draft.organizationName}
                  maxLength={80}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => updateDraft("organizationName", event.target.value)}
                  className={settingsInputClass}
                />
              </SettingsField>
              <SettingsField
                id="display-name"
                label="Display Name"
                hint="Short name staff would see. Not shown elsewhere in the app."
              >
                <input
                  id="display-name"
                  value={draft.displayName}
                  maxLength={80}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => updateDraft("displayName", event.target.value)}
                  className={settingsInputClass}
                />
              </SettingsField>
              <SettingsSelect
                id="time-zone"
                label="Time Zone"
                hint="Prototype clock for a future operations view."
                value={draft.timeZone}
                options={TIME_ZONE_OPTIONS}
                onChange={(value) => updateDraft("timeZone", value)}
              />
              <SettingsSelect
                id="default-owner"
                label="Default operational owner"
                hint="Fictional staff from the demo roster. Case owners are unchanged."
                value={draft.defaultOwner}
                options={OWNER_OPTIONS}
                onChange={(value) => updateDraft("defaultOwner", value)}
              />
            </div>
          </SettingsSection>

          <SettingsSection
            id="vob-rules"
            title="VOB Rules"
            description="Prototype verification timing and safeguards. The VOB workspace does not read these controls."
          >
            <LockedRule
              title="UNKNOWN must never automatically become NO"
              detail="An unresolved prior authorization requirement stays UNKNOWN until a person records YES or NO. This safeguard is not a switch and cannot be turned off."
            />
            <div className="mt-5 grid gap-5 sm:grid-cols-2">
              <SettingsSelect
                id="vob-follow-up"
                label="Default VOB follow-up interval"
                hint="Prototype default: 1 business day. Not applied to the VOB queue."
                value={draft.vobFollowUpInterval}
                options={VOB_FOLLOW_UP_OPTIONS}
                onChange={(value) => updateDraft("vobFollowUpInterval", value)}
              />
              <SettingsSelect
                id="unable-to-verify"
                label="Unable-to-verify escalation timing"
                hint="Inability to verify is not inactive coverage. Prototype timing only."
                value={draft.unableToVerifyEscalation}
                options={UNABLE_TO_VERIFY_OPTIONS}
                onChange={(value) => updateDraft("unableToVerifyEscalation", value)}
              />
            </div>
            <div className="mt-2">
              <ToggleRow
                id="unknown-human-review"
                label="Require human review when PA requirement is UNKNOWN"
                description="Staff must resolve UNKNOWN before treating a prior authorization requirement as decided."
                checked={draft.requireHumanReviewWhenUnknown}
                onChange={(checked) => updateDraft("requireHumanReviewWhenUnknown", checked)}
                notice={
                  draft.requireHumanReviewWhenUnknown
                    ? undefined
                    : "Preview only. VOB and prior authorization screens still require human review, and UNKNOWN still does not become NO."
                }
              />
              <ToggleRow
                id="inactive-coverage"
                label="Inactive coverage blocks authorization workflow"
                description="Inactive eligibility stops the authorization workflow until insurance is reviewed."
                checked={draft.inactiveCoverageBlocksWorkflow}
                onChange={(checked) => updateDraft("inactiveCoverageBlocksWorkflow", checked)}
                notice={
                  draft.inactiveCoverageBlocksWorkflow
                    ? undefined
                    : "Preview only. Inactive coverage still stops the authorization workflow in VOB."
                }
              />
            </div>
          </SettingsSection>

          <SettingsSection
            id="prior-authorization-rules"
            title="Prior Authorization Rules"
            description="Prototype authorization timing and submission safeguards. Existing prior authorization cases keep their current rules."
          >
            <div className="grid gap-5 sm:grid-cols-2">
              <SettingsNumberField
                id="payer-follow-up"
                label="Payer follow-up interval"
                hint="Default is 3 days after submission. This is an operational rule, not a payer rule, and it is not saved from this screen."
                value={draft.payerFollowUpDays}
                min={1}
                max={14}
                suffix="days after submission"
                onChange={(value) => updateDraft("payerFollowUpDays", value)}
              />
              <SettingsNumberField
                id="low-unit-threshold"
                label="Low-unit alert threshold"
                hint="Default is 3 remaining units. Units are operational counts, not clinical necessity."
                value={draft.lowUnitThreshold}
                min={1}
                max={30}
                suffix="remaining units"
                onChange={(value) => updateDraft("lowUnitThreshold", value)}
              />
            </div>

            <div className="mt-6">
              <h3 className="text-sm font-semibold text-slate-900">Expiration alerts</h3>
              <p className="mt-1 text-sm text-slate-600">
                Defaults: 14 days Upcoming, 7 days High, 3 days Urgent, and Expired
                Critical. These are operational alerts, not clinical decisions.
              </p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <ExpirationField
                  id="expiration-upcoming"
                  label="Upcoming"
                  variant="upcoming"
                  value={draft.upcomingDays}
                  onChange={(value) => updateDraft("upcomingDays", value)}
                />
                <ExpirationField
                  id="expiration-high"
                  label="High"
                  variant="high"
                  value={draft.highDays}
                  onChange={(value) => updateDraft("highDays", value)}
                />
                <ExpirationField
                  id="expiration-urgent"
                  label="Urgent"
                  variant="urgent"
                  value={draft.urgentDays}
                  onChange={(value) => updateDraft("urgentDays", value)}
                />
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                  <StatusBadge label="Critical" variant="critical" />
                  <p className="mt-2 text-sm font-medium text-slate-900">Expired</p>
                  <p className="mt-1 text-sm text-slate-600">
                    Fixed. An expired authorization is Critical. This level is not a day
                    count and cannot be edited.
                  </p>
                </div>
              </div>
              {expirationWarning ? (
                <p className="mt-3 text-sm font-medium text-amber-900" role="status">
                  {expirationWarning}
                </p>
              ) : null}
            </div>

            <div className="mt-4">
              <ToggleRow
                id="require-documentation"
                label="Require documentation completion before submission"
                description="Required packet items must be complete before a case can be submitted."
                checked={draft.requireDocumentationBeforeSubmission}
                onChange={(checked) =>
                  updateDraft("requireDocumentationBeforeSubmission", checked)
                }
                notice={
                  draft.requireDocumentationBeforeSubmission
                    ? undefined
                    : "Preview only. Missing required documentation still blocks submission in the prior authorization workspace."
                }
              />
              <ToggleRow
                id="require-human-review"
                label="Require human review before submission"
                description="A person must review the case. Documents alone do not make it ready."
                checked={draft.requireHumanReviewBeforeSubmission}
                onChange={(checked) =>
                  updateDraft("requireHumanReviewBeforeSubmission", checked)
                }
                notice={
                  draft.requireHumanReviewBeforeSubmission
                    ? undefined
                    : "Preview only. Human review is still required before submission in the prior authorization workspace."
                }
              />
            </div>
            <div className="mt-4">
              <LockedRule
                title="Reauthorization creates a new case and preserves the historical authorization number"
                detail="Starting a reauthorization opens a new case. The earlier authorization number stays on the historical case and is not overwritten."
              />
            </div>
          </SettingsSection>

          <SettingsSection
            id="notifications"
            title="Notifications"
            description="In-app notification preferences for this preview. SMS and email integrations are not included."
          >
            <p className="mb-2 text-sm text-slate-600">
              Turning a preference off here does not silence alerts on Dashboard, Action
              Queue, or Prior Authorizations.
            </p>
            <div>
              {NOTIFICATION_FIELDS.map((field) => {
                const held = field.key !== "inApp" && !draft.notifications.inApp;
                return (
                  <ToggleRow
                    key={field.key}
                    id={`notification-${field.key}`}
                    label={field.label}
                    description={field.description}
                    checked={held ? false : draft.notifications[field.key]}
                    disabled={held}
                    onChange={(checked) => updateNotification(field.key, checked)}
                    notice={
                      held
                        ? "Held in this preview because in-app notifications are off."
                        : undefined
                    }
                  />
                );
              })}
            </div>
          </SettingsSection>

          <SettingsSection
            id="users-roles"
            title="Users & Roles"
            description="Prototype roles for a future access model. Authentication and permissions are not built, and no one can sign in from this screen."
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] border-collapse text-left text-[15px] leading-6">
                <caption className="sr-only">
                  Prototype roles and the access they will eventually describe
                </caption>
                <thead>
                  <tr className="border-b border-slate-200 text-xs tracking-wide text-slate-500 uppercase">
                    <th scope="col" className="py-2.5 pr-4 font-medium">
                      Role
                    </th>
                    <th scope="col" className="py-2.5 pr-4 font-medium">
                      Future access
                    </th>
                    <th scope="col" className="py-2.5 font-medium">
                      Access today
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {PROTOTYPE_ROLES.map((role) => (
                    <tr key={role.role} className="border-b border-slate-100 align-top">
                      <th scope="row" className="py-3 pr-4 font-medium text-slate-900">
                        {role.role}
                      </th>
                      <td className="py-3 pr-4 text-slate-700">{role.description}</td>
                      <td className="py-3 whitespace-nowrap">
                        <OperationalBadge label="Not enforced" tone="neutral" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SettingsSection>

          <SettingsSection
            id="security-compliance"
            title="Security & Compliance"
            description="Production requirements and planned controls. None of these are active features in this prototype."
          >
            <p
              className="mb-5 rounded-lg border border-red-200 border-l-4 border-l-red-600 bg-red-50 px-4 py-3 text-[15px] text-red-900"
              role="note"
            >
              This prototype is not HIPAA compliant. The items below are production
              requirements and planned controls. They do not exist in the product today.
            </p>
            <ul className="divide-y divide-slate-100">
              {SECURITY_CONTROLS.map((control) => (
                <li
                  key={control.title}
                  className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium text-slate-900">{control.title}</p>
                    <p className="mt-1 text-sm text-slate-600">{control.detail}</p>
                  </div>
                  <div className="shrink-0">
                    <OperationalBadge label={control.status} tone="warning" />
                  </div>
                </li>
              ))}
            </ul>
          </SettingsSection>

          <SettingsSection
            id="integrations"
            title="Integrations"
            description="Future connection placeholders. No APIs, credentials, secrets, or live integrations are configured."
          >
            <div className="grid gap-4 sm:grid-cols-2">
              {INTEGRATION_PLACEHOLDERS.map((integration) => (
                <article
                  key={integration.name}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[15px] font-semibold text-slate-900">
                      {integration.name}
                    </h3>
                    <OperationalBadge label="Not Connected" tone="neutral" />
                  </div>
                  <p className="mt-2 text-sm text-slate-600">{integration.detail}</p>
                </article>
              ))}
            </div>
          </SettingsSection>
        </div>
      </div>
    </div>
  );
}

function ExpirationField({
  id,
  label,
  variant,
  value,
  onChange,
}: {
  id: string;
  label: "Upcoming" | "High" | "Urgent";
  variant: "upcoming" | "high" | "urgent";
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="rounded-lg border border-slate-200 px-4 py-3">
      <StatusBadge label={label} variant={variant} />
      <label htmlFor={id} className="mt-3 block text-sm font-medium text-slate-800">
        Days before expiration
      </label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={1}
        max={60}
        value={value}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (!Number.isFinite(next)) {
            return;
          }
          onChange(Math.min(60, Math.max(1, Math.trunc(next))));
        }}
        className={`${settingsInputClass} mt-2 max-w-28`}
      />
    </div>
  );
}
