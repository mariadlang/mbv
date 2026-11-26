import { expect, test } from "@playwright/test";

test("registration goes directly from the demo to a free account with a 30-day Premium trial", async ({ page }) => {
  const waitlistRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/launch-access/")) waitlistRequests.push(request.url());
  });
  await page.goto("/?e2e-auth=signed-out");
  const cookies = page.getByRole("button", { name: "Solo necesarias" });
  await cookies.click();
  const hero = page.locator(".landing-hero");
  await expect(hero.getByText(/probar Alimentación y Entrenamiento gratis durante 30 días/)).toBeVisible();
  await expect(hero.getByRole("link", { name: "Ver cómo funciona" })).toHaveAttribute("href", "#demo");
  await hero.getByRole("link", { name: "Ver cómo funciona" }).click();
  await expect(page).toHaveURL(/#demo$/);
  await expect(page.locator("#demo")).toBeInViewport();
  const plans = page.locator("section#planes");
  await expect(plans.getByRole("heading", { name: "Gratis", exact: true })).toBeVisible();
  await expect(plans.getByRole("heading", { name: "Premium", exact: true })).toBeVisible();
  await expect(page.locator(".landing-launch-modal, .landing-launch-invitation")).toHaveCount(0);
  const trial = page.getByRole("region", { name: "Prueba Premium durante 30 días" });
  await trial.getByRole("link", { name: "Empezar gratis" }).click();
  await expect(page).toHaveURL(/\/signup$/);
  await expect(page.getByRole("textbox", { name: /correo/i }).first()).toBeVisible();
  expect(waitlistRequests).toEqual([]);
});
