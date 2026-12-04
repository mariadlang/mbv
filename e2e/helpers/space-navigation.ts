import type { Page } from "@playwright/test";

export async function openSpaceShortcut(page: Page, href: string, name: string) {
  const sidebarLink = page.locator(`.sidebar__space-shortcuts a[href="${href}"]`);
  if (await sidebarLink.isVisible()) await sidebarLink.click();
  else {
    await page.getByRole("button", { name: "Abrir menú", exact: true }).click();
    await page.locator(".mobile-drawer").getByRole("link", { name, exact: true }).click();
  }
}
