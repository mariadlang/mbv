import { describe, expect, it } from "vitest";
import { createEmptySnapshot, type PlannerSnapshot } from "@/src/domain/planner";
import type { PlannerRepository } from "@/src/repositories/interfaces/PlannerRepository";
import { linkedListItem } from "@/src/domain/linkedListTasks";
import { createPlannerService } from "./plannerService";
class MemoryRepository implements PlannerRepository {
  snapshot = createEmptySnapshot();
  async load() { return structuredClone(this.snapshot); }
  async replace(snapshot: PlannerSnapshot) { this.snapshot = structuredClone(snapshot); }
  async clear() { this.snapshot = createEmptySnapshot(); }
  close() {}
}
async function setup() {
  const repository = new MemoryRepository();
  const service = createPlannerService(repository);
  const created = await service.createBrainDumpItem({ title: "comprar café", type: "shopping", priority: "medium" });
  const itemId = created.brainDumpItems[0].id;
  const scheduled = await service.scheduleBrainDumpItem(itemId, "2026-12-11");
  return { service, repository, itemId, taskId: scheduled.tasks[0].id };
}
describe("one execution state across lists, day and week", () => {
  it("completes from Today, reopens from lists and persists both states", async () => {
    const { service, itemId, taskId } = await setup();
    await service.toggleTask(taskId);
    expect((await service.load()).brainDumpItems[0].status).toBe("completed");
    const reopened = await service.updateBrainDumpItem(itemId, { status: "idea" });
    expect(reopened.tasks[0]).toMatchObject({ id: taskId, status: "planned", completedAt: undefined });
    expect(reopened.brainDumpItems[0].status).toBe("planned");
    const completed = await service.updateBrainDumpItem(itemId, { status: "completed" });
    expect(completed.tasks[0].status).toBe("completed");
    expect(completed.tasks[0].completedAt).toBeTruthy();
    expect((await service.load()).tasks).toEqual(completed.tasks);
  });
  it("reuses one ID through repeated scheduling, weekly edits and completed moves", async () => {
    const { service, itemId, taskId } = await setup();
    await Promise.all([service.scheduleBrainDumpItem(itemId, "2026-12-12", "weekly"), service.scheduleBrainDumpItem(itemId, "2026-12-12", "weekly")]);
    await service.updateTask(taskId, { title: "comprar café molido", date: "2026-12-13" });
    await service.toggleTask(taskId);
    await service.rescheduleTask(taskId, "2026-12-14");
    const moved = await service.scheduleBrainDumpItem(itemId, "2026-12-15", "weekly");
    expect(moved.tasks).toHaveLength(1);
    expect(moved.tasks[0]).toMatchObject({ id: taskId, title: "comprar café molido", date: "2026-12-15", status: "completed" });
    expect(moved.brainDumpItems[0]).toMatchObject({ convertedTaskId: taskId, title: "comprar café molido", tentativeDate: "2026-12-15", status: "completed" });
    expect((await service.load()).tasks).toEqual(moved.tasks);
  });
  it("edits the linked task from the list without replacing its identity or timing", async () => {
    const { service, itemId, taskId } = await setup();
    await service.updateTask(taskId, { title: "comprar café", time: "09:30", estimatedMinutes: 20 });
    const edited = await service.updateBrainDumpItem(itemId, { title: "comprar té", tentativeDate: "2026-12-12" });
    expect(edited.tasks[0]).toMatchObject({ id: taskId, title: "comprar té", date: "2026-12-12", time: "09:30", estimatedMinutes: 20 });
    const flexible = await service.updateBrainDumpItem(itemId, { tentativeDate: null, status: "idea" });
    expect(flexible.tasks[0]).toMatchObject({ id: taskId, date: undefined, status: "inbox" });
  });
  it("projects historical mismatches from the task without mutating the stored input", async () => {
    const { service } = await setup();
    const snapshot = await service.load();
    snapshot.tasks[0].status = "completed";
    expect(linkedListItem(snapshot.brainDumpItems[0], snapshot.tasks).status).toBe("completed");
    expect(snapshot.brainDumpItems[0].status).toBe("planned");
  });
  it("detaches a deleted task and creates only one replacement when scheduled again", async () => {
    const { service, itemId, taskId } = await setup();
    const removed = await service.deleteTask(taskId);
    expect(removed.brainDumpItems[0]).toMatchObject({ convertedTaskId: undefined, status: "idea" });
    const result = await service.scheduleBrainDumpItem(itemId, "2026-12-12");
    expect(result.tasks).toHaveLength(1);
    expect(result.tasks[0].id).not.toBe(taskId);
  });
});
