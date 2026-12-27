// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { I18nProvider } from "@/src/i18n/I18nProvider";
import { createEmptySnapshot } from "@/src/domain/planner";
import type { UserAccess } from "@/src/domain/access";
import type { PlannerController } from "@/src/hooks/usePlanner";
import { QuickCaptureDrawer } from "./QuickCaptureDrawer";

afterEach(cleanup);
describe("quick capture draft lifetime", () => {
  it("keeps typed text across parent saving rerenders and a failed persistence attempt", async () => {
    const createTaskDetailed = vi.fn().mockRejectedValue(new Error("Local storage unavailable"));
    const planner = { snapshot: createEmptySnapshot(), createTaskDetailed } as unknown as PlannerController;
    const access = { role: "superadmin", accessStatus: "paid_annual" } as UserAccess;
    const onClose = vi.fn();
    const screen = (saving = false) => <I18nProvider><MemoryRouter><QuickCaptureDrawer open defaults={{ source: "today", date: "2026-10-02" }} planner={{ ...planner, saving }} access={access} onClose={() => onClose()} /></MemoryRouter></I18nProvider>;
    const view = render(screen());
    await waitFor(() => expect((view.getByLabelText("Nombre") as HTMLInputElement).value).toBe(""));
    fireEvent.change(view.getByLabelText("Nombre"), { target: { value: "No borrar mi acción" } });
    view.rerender(screen(true));
    await waitFor(() => expect((view.getByLabelText("Nombre") as HTMLInputElement).value).toBe("No borrar mi acción"));
    fireEvent.click(view.getByRole("button", { name: "Guardar" }));
    await view.findByRole("alert");
    expect((view.getByLabelText("Nombre") as HTMLInputElement).value).toBe("No borrar mi acción");
    expect(onClose).not.toHaveBeenCalled();
    expect(createTaskDetailed).toHaveBeenCalledTimes(1);
  });
});

describe("capture receipts", () => {
  it.each([undefined, "2026-12-12"])("opens the saved record for date %s", async (date) => {
    const snapshot = createEmptySnapshot();
    const next = { ...snapshot, tasks: [{ id: "coffee", title: "comprar café", date, priority: "medium", status: date ? "planned" : "inbox" }] };
    const createTaskDetailed = vi.fn().mockResolvedValue(next);
    const planner = { snapshot, createTaskDetailed } as unknown as PlannerController;
    const access = { role: "superadmin", accessStatus: "paid_annual" } as UserAccess;
    const view = render(<I18nProvider><MemoryRouter><QuickCaptureDrawer open defaults={{ source: "global", date }} planner={planner} access={access} onClose={vi.fn()} /></MemoryRouter></I18nProvider>);
    await waitFor(() => expect((view.getByLabelText("Nombre") as HTMLInputElement).value).toBe(""));
    fireEvent.change(view.getByLabelText("Nombre"), { target: { value: "comprar café" } });
    fireEvent.click(view.getByRole("button", { name: "Guardar" }));
    const link = await view.findByRole("link", { name: "Ver" });
    expect(link.getAttribute("href")).toBe(date ? `/app/planning?view=day&date=${date}&task=coffee` : "/app/life-hub?tab=lists&task=coffee");
    expect(createTaskDetailed).toHaveBeenCalledWith(expect.objectContaining({ title: "comprar café", date, goalId: undefined, projectId: undefined }));
  });
});
