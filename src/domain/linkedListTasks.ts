import type { BrainDumpItem, PlannerSnapshot, Task } from "./planner";

/** Once scheduled, the task is the execution record; the list keeps its category. */
export function linkedListItem(item: BrainDumpItem, tasks: Task[]): BrainDumpItem {
  const task = tasks.find((task) => task.id === item.convertedTaskId);
  if (!task) return item;
  return { ...item, title: task.title, tentativeDate: task.date, goalId: task.goalId,
    projectId: task.projectId, periodPlanId: task.periodPlanId, priority: task.priority,
    status: task.status === "completed" ? "completed" : task.status === "cancelled" ? "released" : task.date ? "planned" : "idea",
    updatedAt: task.updatedAt };
}

/** Update linked list records in the same repository write as their task. */
export function reconcileLinkedListTasks(before: PlannerSnapshot, next: PlannerSnapshot): PlannerSnapshot {
  if (before.tasks === next.tasks) return next;
  const previous = new Map(before.tasks.map((task) => [task.id, task]));
  const current = new Map(next.tasks.map((task) => [task.id, task]));
  return { ...next, brainDumpItems: next.brainDumpItems.map((item) => {
    if (!item.convertedTaskId) return item;
    const task = current.get(item.convertedTaskId);
    if (task && task !== previous.get(task.id)) return linkedListItem(item, next.tasks);
    if (!task && previous.has(item.convertedTaskId)) return { ...item, convertedTaskId: undefined, destination: undefined, tentativeDate: undefined, status: "idea" };
    return item;
  }) };
}
