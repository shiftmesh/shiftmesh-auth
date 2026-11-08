import { expect, test, type Page } from "@playwright/test";
import { E2E_EMAIL, E2E_PASSWORD } from "./constants.cjs";
import {
  dropExceptionView,
  ensureWorkerMigration,
  insertFictionalHumanReview,
  removeFictionalHumanReview,
  restoreExceptionView,
} from "./local-stack.cjs";

test.describe.serial("eligibility exception queue", () => {
  test.beforeAll(() => {
    ensureWorkerMigration();
    dropExceptionView();
  });

  test.afterAll(() => {
    removeFictionalHumanReview();
    restoreExceptionView();
  });

  test("shows an operational error when the exception view is unavailable", async ({ page }) => {
    await signIn(page);
    await page.goto("/action-queue");
    const alert = page.getByRole("alert", { name: "Eligibility exceptions unavailable" });
    await expect(alert.getByRole("heading", { name: "Eligibility exceptions could not be loaded" })).toBeVisible();
    await expect(alert).toContainText("not an empty queue");
    await expect(alert).not.toContainText("retries are exhausted");
    const html = await page.content();
    expect(html.includes("PGRST")).toBeFalsy();
    expect(html.includes("42703")).toBeFalsy();
    expect(html.includes("eligibility_automation_exceptions")).toBeFalsy();
    expect(html.toLowerCase().includes("password")).toBeFalsy();
  });

  test("shows an empty exception queue when nothing needs a person", async ({ page }) => {
    restoreExceptionView();
    await signIn(page);
    await page.goto("/action-queue");
    const section = page.getByRole("region", { name: "Actionable exceptions" });
    await expect(section).toBeVisible();
    await expect(section).not.toContainText("VOB-9801");
    await expect(
      page.getByRole("heading", { name: "Eligibility exceptions could not be loaded" }),
    ).toHaveCount(0);
  });

  test("shows a fictional human-review exception", async ({ page }) => {
    insertFictionalHumanReview();
    await signIn(page);
    await page.goto("/action-queue");
    const section = page.getByRole("region", { name: "Actionable exceptions" });
    await expect(section.getByRole("link", { name: "VOB-9801" })).toBeVisible();
    await expect(section).toContainText("Payer benefit status was pending");
    await section.getByRole("link", { name: "VOB-9801" }).click();
    await expect(page).toHaveURL(/\/vob\/VOB-9801$/);
    await expect(page.getByText("In Progress", { exact: true }).first()).toBeVisible();
  });
});

async function signIn(page: Page) {
  await page.goto("/login?next=/vob");
  if (new URL(page.url()).pathname === "/vob") {
    return;
  }
  await page.getByLabel("Email").fill(E2E_EMAIL);
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => url.pathname === "/vob");
}
