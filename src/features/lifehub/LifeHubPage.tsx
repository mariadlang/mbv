"use client";

/* eslint-disable jsx-a11y/no-autofocus -- Contextual editors open after an explicit user action. */
/* eslint-disable @next/next/no-img-element */

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  Bell,
  CalendarDays,
  Cloud,
  Camera,
  Check,
  Circle,
  Dumbbell,
  ImagePlus,
  MoonStar,
  Plus,
  Sparkles,
  Sun,
  Pencil,
  Save,
  Trash2,
  X,
  Utensils,
} from "lucide-react";
import { linkedListItem } from "@/src/domain/linkedListTasks";
import { useCapturedTaskFocus } from "@/src/hooks/useCapturedTaskFocus";
import type { BrainDumpType } from "@/src/domain/planner";
import type { PlannerController } from "@/src/hooks/usePlanner";
import { getWeekDates, toLocalDateKey } from "@/src/lib/dates";
import { Badge, Button, Card, SectionHeading } from "@/src/components/ui/Primitives";
import { imageUploadSchema } from "@/src/lib/schemas";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";
import { ChallengesPage } from "@/src/features/challenges/ChallengesPage";
import type { QuickCaptureDefaults } from "@/src/features/tasks/QuickCaptureDrawer";
import { getTrialPlanningDateBounds, isTrialPlanningDateAllowed, isTrialPlanningMonthAllowed, type UserAccess } from "@/src/domain/access";
import { useI18n } from "@/src/i18n/I18nProvider";
import type { NavigationSpaceProgressMessageKey } from "@/src/i18n/messages/features/navigation-space-progress";
import { useCalendarIntegration } from "@/src/hooks/useCalendarIntegration";
import { calendarEventTimeLabel, isValidCalendarDateKey } from "@/src/domain/calendar";
import { publicConfig } from "@/src/lib/publicConfig";
import { useUnsavedDraft, useDraftNavigation } from "@/src/components/navigation/UnsavedDraftProvider";

type HubTab = "lists" | "routines" | "fitness" | "challenges" | "vision" | "events";
type ListDateMode = "flexible" | "month" | "date";
type HubSaveKind = "event" | "routine" | "item" | "inbox" | "conversion" | "vision";
type ListDraft = { title: string; dateMode: ListDateMode; date: string; goalId: string; projectId: string };

const hubTabs: Array<{ id: HubTab; labelKey: NavigationSpaceProgressMessageKey }> = [
  { id: "lists", labelKey: "space.tab.lists" },
  { id: "routines", labelKey: "space.tab.routines" },
  { id: "challenges", labelKey: "space.tab.challenges" },
  { id: "vision", labelKey: "space.tab.vision" },
  { id: "events", labelKey: "space.tab.calendar" },
];

const toolTabs = hubTabs.filter((item) => item.id !== "lists");

const listLabelKeys: Record<BrainDumpType, NavigationSpaceProgressMessageKey> = {
  wishlist: "space.list.wishlist",
  want_to_do: "space.list.wantToDo",
  must_do: "space.list.mustDo",
  shopping: "space.list.shopping",
  want_to_learn: "space.list.wantToLearn",
  want_to_read: "space.list.wantToRead",
  watch_list: "space.list.watch",
};

const eventLabelKeys = {
  medical: "space.event.category.medical",
  birthday: "space.event.category.birthday",
  social: "space.event.category.social",
  work: "space.event.category.work",
  wellness: "space.event.category.wellness",
  personal: "space.event.category.personal",
} as const satisfies Record<string, NavigationSpaceProgressMessageKey>;

async function fileToDataUrl(file: File, signal?: AbortSignal): Promise<string> {
  imageUploadSchema.parse({ type: file.type, size: file.size });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const cleanup = () => signal?.removeEventListener("abort", abort);
    const abort = () => {
      reader.abort();
      cleanup();
      reject(new DOMException("Image read cancelled", "AbortError"));
    };
    reader.onload = () => { cleanup(); resolve(String(reader.result)); };
    reader.onerror = () => { cleanup(); reject(reader.error ?? new Error("Image read failed")); };
    reader.onabort = () => { cleanup(); reject(new DOMException("Image read cancelled", "AbortError")); };
    if (signal?.aborted) { abort(); return; }
    signal?.addEventListener("abort", abort, { once: true });
    reader.readAsDataURL(file);
  });
}

export function LifeHubPage({ planner, access, onQuickCapture }: { planner: PlannerController; access: UserAccess; onQuickCapture: (defaults: QuickCaptureDefaults) => void }) {
  const { m, formatDate } = useI18n();
  const { snapshot } = planner;
  useCapturedTaskFocus();
  const brainItems = snapshot.brainDumpItems.map((item) => linkedListItem(item, snapshot.tasks));
  const calendarIntegration = useCalendarIntegration();
  const today = toLocalDateKey(new Date());
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const draftNavigation = useDraftNavigation();
  const initialEvent = snapshot.events.find((item) => item.id === searchParams.get("event") && item.status !== "cancelled");
  const requestedDate = searchParams.get("date");
  const initialEventDate = initialEvent?.startDate || (requestedDate && isValidCalendarDateKey(requestedDate) ? requestedDate : today);
  const requestedTab = searchParams.get("tab");
  const normalizedRequestedTab = requestedTab === "calendar" ? "events" : requestedTab;
  const tab = hubTabs.some((item) => item.id === normalizedRequestedTab) ? normalizedRequestedTab as HubTab : "lists";
  const [message, setMessage] = useState("");
  const [planningError, setPlanningError] = useState("");
  const [listFilter, setListFilter] = useState<"all" | BrainDumpType>("all");
  const [creatingItem, setCreatingItem] = useState(false);
  const itemEditorRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (creatingItem) itemEditorRef.current?.scrollIntoView?.({ block: "center" });
  }, [creatingItem]);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<ListDraft & { type: BrainDumpType }>({ title: "", dateMode: "flexible", date: "", goalId: "", projectId: "", type: "want_to_do" });
  const [convertingItemId, setConvertingItemId] = useState<string | null>(null);
  const [conversionDestination, setConversionDestination] = useState<"monthly" | "weekly" | "daily">("daily");
  const [conversionDate, setConversionDate] = useState(today);
  const [editingInboxTaskId, setEditingInboxTaskId] = useState<string | null>(null);
  const [inboxEdit, setInboxEdit] = useState({ title: "", date: "", goalId: "", projectId: "" });
  const [itemBaseline, setItemBaseline] = useState("");
  const [inboxBaseline, setInboxBaseline] = useState("");
  const [conversionBaseline, setConversionBaseline] = useState("");
  const [editingRoutineId, setEditingRoutineId] = useState<string | null>(null);
  const [routineName, setRoutineName] = useState(() => m("space.routine.defaultName"));
  const [routinePeriod, setRoutinePeriod] = useState<"am" | "afternoon" | "pm">("am");
  const [routineSteps, setRoutineSteps] = useState("");
  const [quote, setQuote] = useState("");
  const [visionImage, setVisionImage] = useState<string | null>(null);
  const [visionReminder, setVisionReminder] = useState(false);
  const [visionFrequency, setVisionFrequency] = useState<"daily" | "weekly" | "monthly" | "quarterly">("weekly");
  const [imageLoading, setImageLoading] = useState(false);
  const visionUpload = useRef<HTMLInputElement>(null);
  const visionRead = useRef<AbortController | null>(null);
  const visionReadVersion = useRef(0);
  useEffect(() => () => {
    visionReadVersion.current += 1;
    visionRead.current?.abort();
    visionRead.current = null;
  }, []);
  const [eventTitle, setEventTitle] = useState(initialEvent?.title ?? "");
  const [eventDate, setEventDate] = useState(initialEventDate);
  const [eventEndDate, setEventEndDate] = useState(initialEvent?.endDate ?? initialEventDate);
  const [eventStartTime, setEventStartTime] = useState(initialEvent?.startTime ?? initialEvent?.time ?? "09:00");
  const [eventEndTime, setEventEndTime] = useState(initialEvent?.endTime ?? "10:00");
  const [eventAllDay, setEventAllDay] = useState(initialEvent ? initialEvent.allDay ?? !(initialEvent.startTime || initialEvent.time) : false);
  const [eventCalendarId, setEventCalendarId] = useState(initialEvent?.connectedCalendarId ?? "");
  const [eventSyncWithGoogle, setEventSyncWithGoogle] = useState<boolean | null>(initialEvent ? publicConfig.googleCalendarEnabled && initialEvent.calendarProvider === "google" : null);
  const [editingEventId, setEditingEventId] = useState<string | null>(initialEvent?.id ?? null);
  const [eventCategory, setEventCategory] = useState<keyof typeof eventLabelKeys>(initialEvent?.category ?? "personal");
  const [eventBaseline, setEventBaseline] = useState(() => JSON.stringify([eventTitle, eventDate, eventEndDate, eventStartTime, eventEndTime, eventAllDay, eventCalendarId, eventSyncWithGoogle, eventCategory]));
  const [routineBaseline, setRoutineBaseline] = useState(() => JSON.stringify([routineName, routinePeriod, routineSteps]));
  const [busy, setBusy] = useState<HubSaveKind | null>(null);
  const saveLock = useRef(false);
  const [fitnessDate, setFitnessDate] = useState(today);
  const [exercise, setExercise] = useState("");
  const [sets, setSets] = useState(3);
  const [reps, setReps] = useState(10);
  const [weight, setWeight] = useState(0);
  const [mealName, setMealName] = useState(() => m("space.fitness.mealName", { count: 1 }));
  const [calories, setCalories] = useState(0);
  const [protein, setProtein] = useState(0);
  const [carbs, setCarbs] = useState(0);
  const [fat, setFat] = useState(0);
  const initialBodyCheckIn = snapshot.bodyCheckIns.find((item) => item.date === today);
  const [bodyWeight, setBodyWeight] = useState(initialBodyCheckIn?.weight ?? 0);
  const [waist, setWaist] = useState(initialBodyCheckIn?.measurements.cintura ?? 0);
  const [hip, setHip] = useState(initialBodyCheckIn?.measurements.cadera ?? 0);
  const [bodyPhoto, setBodyPhoto] = useState<string | undefined>(initialBodyCheckIn?.photoDataUrl);
  const dateBounds = getTrialPlanningDateBounds(access);
  const monthBounds = dateBounds ? { min: dateBounds.min.slice(0, 7), max: dateBounds.max.slice(0, 7) } : null;
  const canPlanDate = (date: string) => isTrialPlanningDateAllowed(access, date);
  const canPlanTentativeDate = (date: string) => date.length === 7
    ? isTrialPlanningMonthAllowed(access, date)
    : isTrialPlanningDateAllowed(access, date);

  const defaultEventCalendar = calendarIntegration.snapshot.calendars.find((item) => item.isDefault && item.isWritable);
  const selectedEventCalendarId = eventCalendarId || defaultEventCalendar?.id || "";
  const shouldSyncEventWithGoogle = publicConfig.googleCalendarEnabled && (eventSyncWithGoogle ?? Boolean(!editingEventId && calendarIntegration.connected && defaultEventCalendar));
  const editingPlannerEvent = editingEventId ? snapshot.events.find((item) => item.id === editingEventId) : undefined;

  const selectedWorkout = snapshot.workoutLogs.find((item) => item.date === fitnessDate);
  const selectedNutrition = snapshot.nutritionLogs.find((item) => item.date === fitnessDate);
  const selectedBodyCheckIn = snapshot.bodyCheckIns.find((item) => item.date === fitnessDate);
  const fitnessWeek = useMemo(() => getWeekDates(new Date(`${fitnessDate}T12:00:00`), snapshot.profile?.weekStartsOn ?? 1), [fitnessDate, snapshot.profile?.weekStartsOn]);
  const fitnessWeekStart = toLocalDateKey(fitnessWeek[0]);
  const fitnessWeekEnd = toLocalDateKey(fitnessWeek[6]);
  const weeklyWorkoutLogs = snapshot.workoutLogs.filter((item) => item.date >= fitnessWeekStart && item.date <= fitnessWeekEnd);
  const weeklyExerciseCount = weeklyWorkoutLogs.reduce((total, log) => total + log.exercises.length, 0);
  const dailyMacros = (selectedNutrition?.meals ?? []).reduce((total, meal) => ({
    calories: total.calories + (meal.calories ?? 0), protein: total.protein + (meal.protein ?? 0),
    carbs: total.carbs + (meal.carbs ?? 0), fat: total.fat + (meal.fat ?? 0),
  }), { calories: 0, protein: 0, carbs: 0, fat: 0 });
  const selectTab = (nextTab: HubTab) => {
    draftNavigation.request(() => setSearchParams({ tab: nextTab }));
  };
  const openInboxCapture = () => {
    draftNavigation.request(() => {
      if (requestedTab !== "lists") setSearchParams({ tab: "lists" });
      onQuickCapture({ source: "inbox" });
    });
  };

  const selectFitnessDate = (nextDate: string) => {
    const resolvedDate = nextDate || today;
    const checkIn = snapshot.bodyCheckIns.find((item) => item.date === resolvedDate);
    setFitnessDate(resolvedDate); setBodyWeight(checkIn?.weight ?? 0); setWaist(checkIn?.measurements.cintura ?? 0);
    setHip(checkIn?.measurements.cadera ?? 0); setBodyPhoto(checkIn?.photoDataUrl);
  };

  const visibleBrainItems = brainItems.filter((item) => listFilter === "all" || item.type === listFilter);
  const inboxTasks = snapshot.tasks.filter((task) => task.status === "inbox" && !brainItems.some((item) => item.convertedTaskId === task.id));

  const runSave = async (kind: HubSaveKind, operation: () => Promise<unknown>): Promise<boolean> => {
    if (saveLock.current) return false;
    saveLock.current = true; setBusy(kind); setPlanningError("");
    try { await operation(); return true; }
    catch { setPlanningError(m("preparation.error")); return false; }
    finally { saveLock.current = false; setBusy(null); }
  };
  const resetRoutine = () => {
    setPlanningError("");
    const name = m("space.routine.defaultName");
    setRoutineName(name); setRoutinePeriod("am"); setRoutineSteps(""); setEditingRoutineId(null);
    setRoutineBaseline(JSON.stringify([name, "am", ""]));
  };
  const saveRoutineDraft = async (): Promise<boolean> => {
    const steps = routineSteps.split("\n").map((item) => item.trim()).filter(Boolean);
    if (!routineName.trim() || !steps.length) { setPlanningError(m("preparation.error")); return false; }
    const input = { name: routineName, period: routinePeriod, scheduledDays: editingRoutineId ? snapshot.routines.find((routine) => routine.id === editingRoutineId)?.scheduledDays ?? [0, 1, 2, 3, 4, 5, 6] : [0, 1, 2, 3, 4, 5, 6], steps };
    if (!await runSave("routine", () => editingRoutineId ? planner.updateRoutine(editingRoutineId, input) : planner.createRoutine(input))) return false;
    routineGuard.markSaved(); resetRoutine();
    setMessage(m("space.message.routineSaved"));
    return true;
  };
  const routineGuard = useUnsavedDraft({ dirty: JSON.stringify([routineName, routinePeriod, routineSteps]) !== routineBaseline, saving: busy === "routine", onSave: saveRoutineDraft, onDiscard: resetRoutine });
  const addRoutine = async (event: FormEvent) => { event.preventDefault(); await saveRoutineDraft(); };
  const editRoutine = (routineId: string) => draftNavigation.request(() => {
    const routine = snapshot.routines.find((item) => item.id === routineId);
    if (!routine) return;
    const steps = routine.steps.map((step) => step.title).join("\n");
    setEditingRoutineId(routine.id); setRoutineName(routine.name); setRoutinePeriod(routine.period); setRoutineSteps(steps);
    setRoutineBaseline(JSON.stringify([routine.name, routine.period, steps]));
  });

  const resetVision = () => {
    visionReadVersion.current += 1;
    visionRead.current?.abort();
    visionRead.current = null;
    setImageLoading(false);
    setPlanningError("");
    setQuote(""); setVisionImage(null); setVisionReminder(false); setVisionFrequency("weekly");
    if (visionUpload.current) visionUpload.current.value = "";
  };
  const saveVisionDraft = async (): Promise<boolean> => {
    if (imageLoading) return false;
    if (!quote.trim() && !visionImage) { setPlanningError(m("space.message.visionRequired")); return false; }
    if (!await runSave("vision", () => planner.createVisionBoardItem({
      type: visionImage && quote.trim() ? "mixed" : visionImage ? "image" : "quote",
      content: visionImage || quote.trim(),
      caption: visionImage && quote.trim() ? quote.trim() : undefined,
      reminderEnabled: visionReminder,
      reminderFrequency: visionReminder ? visionFrequency : undefined,
    }))) return false;
    visionGuard.markSaved(); resetVision(); setMessage(m("space.message.visionAdded"));
    return true;
  };
  const visionGuard = useUnsavedDraft({ dirty: Boolean(quote || visionImage || visionReminder || visionFrequency !== "weekly" || imageLoading), saving: busy === "vision" || imageLoading, onSave: saveVisionDraft, onDiscard: resetVision });
  const addVisionItem = async (event: FormEvent) => { event.preventDefault(); await saveVisionDraft(); };

  const uploadVisionImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || saveLock.current || visionRead.current) return;
    const controller = new AbortController();
    visionRead.current = controller;
    const version = ++visionReadVersion.current;
    setImageLoading(true);
    try {
      const dataUrl = await fileToDataUrl(file, controller.signal);
      if (version !== visionReadVersion.current) return;
      setVisionImage(dataUrl);
      setMessage(m("space.message.imageReady"));
    } catch (error) {
      if (version !== visionReadVersion.current) return;
      setMessage(m(error instanceof Error ? "space.message.imageInvalid" : "space.message.imageUnreadable"));
    } finally {
      if (version === visionReadVersion.current) {
        visionRead.current = null;
        setImageLoading(false);
      }
    }
  };

  const enableNotifications = async () => {
    if (!("Notification" in window)) {
      setMessage(m("space.message.notificationsUnsupported"));
      return;
    }
    const permission = await Notification.requestPermission();
    setMessage(permission === "granted" ? m("space.message.notificationsEnabled") : m("space.message.notificationsLater"));
    if (permission === "granted") new Notification(m("space.notification.title"), { body: snapshot.visionBoardItems.find((item) => item.reminderEnabled)?.content || m("space.notification.body") });
  };

  const resetEvent = () => {
    setPlanningError("");
    setEventTitle(""); setEventEndDate(eventDate); setEventStartTime("09:00"); setEventEndTime("10:00"); setEventAllDay(false); setEventSyncWithGoogle(null); setEditingEventId(null);
    setEventBaseline(JSON.stringify(["", eventDate, eventDate, "09:00", "10:00", false, eventCalendarId, null, eventCategory]));
  };
  const saveEventDraft = async (): Promise<boolean> => {
    if (!eventTitle.trim()) { setPlanningError(m("preparation.error")); return false; }
    if (!canPlanDate(eventDate) || !canPlanDate(eventEndDate) || (editingPlannerEvent && !canPlanDate(editingPlannerEvent.startDate))) { setPlanningError(m("space.trialPlanningLimit")); return false; }
    if (eventEndDate < eventDate || (!eventAllDay && eventEndDate === eventDate && eventEndTime <= eventStartTime)) {
      setPlanningError(m("calendar.event.invalidTime"));
      return false;
    }
    setPlanningError("");
    const input = {
      title: eventTitle, startDate: eventDate, endDate: eventEndDate !== eventDate ? eventEndDate : undefined,
      startTime: eventAllDay ? undefined : eventStartTime, endTime: eventAllDay ? undefined : eventEndTime,
      allDay: eventAllDay, timezone: editingPlannerEvent?.timezone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"), category: eventCategory,
      connectedCalendarId: selectedEventCalendarId || undefined, syncWithGoogle: shouldSyncEventWithGoogle,
    };
    if (!await runSave("event", () => editingEventId ? calendarIntegration.updateEvent(editingEventId, input) : calendarIntegration.createEvent(input))) return false;
    eventGuard.markSaved(); resetEvent();
    setMessage(m("space.message.eventSaved"));
    return true;
  };
  const eventGuard = useUnsavedDraft({ dirty: JSON.stringify([eventTitle, eventDate, eventEndDate, eventStartTime, eventEndTime, eventAllDay, eventCalendarId, eventSyncWithGoogle, eventCategory]) !== eventBaseline, saving: busy === "event", onSave: saveEventDraft, onDiscard: resetEvent });
  const addEvent = async (event: FormEvent) => { event.preventDefault(); await saveEventDraft(); };
  const editEvent = (eventId: string) => draftNavigation.request(() => {
    const local = snapshot.events.find((item) => item.id === eventId);
    if (!local) return;
    const endDate = local.endDate ?? local.startDate;
    const startTime = local.startTime ?? local.time ?? "09:00";
    const endTime = local.endTime ?? "10:00";
    const allDay = local.allDay ?? !(local.startTime ?? local.time);
    const calendarId = local.connectedCalendarId ?? selectedEventCalendarId;
    const sync = publicConfig.googleCalendarEnabled && local.calendarProvider === "google";
    setPlanningError(""); setEditingEventId(local.id); setEventTitle(local.title); setEventDate(local.startDate); setEventEndDate(endDate); setEventStartTime(startTime); setEventEndTime(endTime); setEventAllDay(allDay); setEventCalendarId(calendarId); setEventSyncWithGoogle(sync); setEventCategory(local.category);
    setEventBaseline(JSON.stringify([local.title, local.startDate, endDate, startTime, endTime, allDay, calendarId, sync, local.category]));
  });

  const closeListEditors = () => {
    setCreatingItem(false); setEditingItemId(null); setEditingInboxTaskId(null); setConvertingItemId(null);
  };
  const openItemCreation = () => draftNavigation.request(() => {
    closeListEditors(); setPlanningError(""); setMessage("");
    const draft: typeof editDraft = { title: "", type: listFilter === "all" ? "wishlist" : listFilter, dateMode: "flexible", date: "", goalId: "", projectId: "" };
    setEditDraft(draft); setItemBaseline(JSON.stringify(draft)); setCreatingItem(true);
  });
  const openItemEditor = (itemId: string) => draftNavigation.request(() => {
    const item = brainItems.find((candidate) => candidate.id === itemId);
    if (!item) return;
    if (item.tentativeDate && !canPlanTentativeDate(item.tentativeDate)) { setPlanningError(m("space.trialPlanningLimit")); return; }
    setPlanningError("");
    closeListEditors();
    setEditingItemId(item.id);
    const draft: typeof editDraft = { title: item.title, type: item.type, dateMode: item.tentativeDate?.length === 10 ? "date" : item.tentativeDate?.length === 7 ? "month" : "flexible", date: item.tentativeDate ?? "", goalId: item.goalId ?? "", projectId: item.projectId ?? "" };
    setEditDraft(draft); setItemBaseline(JSON.stringify(draft));
  });

  const saveItemDraft = async (): Promise<boolean> => {
    if ((!creatingItem && !editingItemId) || editDraft.title.trim().length < 2) { setPlanningError(m("preparation.error")); return false; }
    if (editDraft.dateMode !== "flexible" && editDraft.date && !canPlanTentativeDate(editDraft.date)) { setPlanningError(m("space.trialPlanningLimit")); return false; }
    setPlanningError("");
    setMessage("");
    if (!await runSave("item", () => creatingItem ? planner.createBrainDumpItem({ title: editDraft.title, type: editDraft.type }) : planner.updateBrainDumpItem(editingItemId!, { title: editDraft.title, type: editDraft.type, tentativeDate: editDraft.dateMode === "flexible" ? null : editDraft.date || null, goalId: editDraft.goalId || null, projectId: editDraft.projectId || null }))) return false;
    itemGuard.markSaved(); closeListEditors();
    if (creatingItem && listFilter !== "all") setListFilter(editDraft.type);
    setMessage(creatingItem ? m("space.lists.added", { name: editDraft.title.trim(), list: m(listLabelKeys[editDraft.type]) }) : m("space.message.ideaUpdated"));
    return true;
  };
  const itemGuard = useUnsavedDraft({ dirty: Boolean((creatingItem || editingItemId) && (JSON.stringify(editDraft) !== itemBaseline || busy === "item")), saving: busy === "item", onSave: saveItemDraft, onDiscard: () => { closeListEditors(); setPlanningError(""); } });
  const saveItemEdit = async (event: FormEvent) => { event.preventDefault(); await saveItemDraft(); };

  const renderItemEditor = (creating = false) => <form ref={creating ? itemEditorRef : undefined} className="brain-item-editor" key={creating ? "new-item" : editingItemId} onSubmit={saveItemEdit}><label><span>{m(creating ? "space.lists.name" : "space.lists.editIdea")}</span><input disabled={Boolean(busy)} autoFocus required minLength={2} value={editDraft.title} onChange={(event) => setEditDraft({ ...editDraft, title: event.target.value })} aria-label={m(creating ? "space.lists.name" : "space.lists.editIdea")} /></label><label><span>{m(creating ? "space.lists.category" : "space.lists.moveList")}</span><select disabled={Boolean(busy)} value={editDraft.type} onChange={(event) => setEditDraft({ ...editDraft, type: event.target.value as BrainDumpType })} aria-label={m(creating ? "space.lists.category" : "space.lists.moveList")}>{Object.entries(listLabelKeys).map(([value, labelKey]) => <option key={value} value={value}>{m(labelKey)}</option>)}</select></label>{!creating && <><DateChoice disabled={Boolean(busy)} mode={editDraft.dateMode} date={editDraft.date} dateBounds={dateBounds} label={editDraft.title} onMode={(dateMode) => { setPlanningError(""); setEditDraft({ ...editDraft, dateMode, date: dateMode === "flexible" ? "" : editDraft.date }); }} onDate={(date) => { setPlanningError(""); setEditDraft({ ...editDraft, date }); }} /><select disabled={Boolean(busy)} value={editDraft.goalId} onChange={(event) => setEditDraft({ ...editDraft, goalId: event.target.value })} aria-label={m("space.lists.ideaGoal")}><option value="">{m("space.field.noGoal")}</option>{snapshot.goals.filter((goal) => goal.status === "active").map((goal) => <option key={goal.id} value={goal.id}>{goal.title}</option>)}</select><select disabled={Boolean(busy)} value={editDraft.projectId} onChange={(event) => setEditDraft({ ...editDraft, projectId: event.target.value })} aria-label={m("space.lists.ideaProject")}><option value="">{m("space.field.noProject")}</option>{snapshot.projects.filter((project) => project.status === "active").map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></>}<div><button disabled={Boolean(busy)} type="submit"><Save size={14} /> {m(busy === "item" ? "space.lists.saving" : "space.action.save")}</button><button disabled={Boolean(busy)} type="button" onClick={() => itemGuard.request(closeListEditors)}><X size={14} /> {m("space.action.cancel")}</button></div></form>;

  const openConversion = (itemId: string) => draftNavigation.request(() => {
    closeListEditors(); setPlanningError(""); setConvertingItemId(itemId); setConversionDestination("daily"); setConversionDate(today);
    setConversionBaseline(JSON.stringify(["daily", today]));
  });
  const saveConversionDraft = async (): Promise<boolean> => {
    if (!convertingItemId || !conversionDate) { setPlanningError(m("preparation.error")); return false; }
    const date = conversionDestination === "monthly"
      ? conversionDate === today.slice(0, 7) ? today : `${conversionDate}-01`
      : conversionDate;
    if (!canPlanDate(date)) { setPlanningError(m("space.trialPlanningLimit")); return false; }
    setPlanningError("");
    if (!await runSave("conversion", () => planner.scheduleBrainDumpItem(convertingItemId, date, conversionDestination))) return false;
    conversionGuard.markSaved(); setConvertingItemId(null);
    const destination = m(conversionDestination === "monthly" ? "space.destination.month" : conversionDestination === "weekly" ? "space.destination.week" : "space.destination.today");
    setMessage(m("space.message.converted", { destination, date }));
    return true;
  };
  const conversionGuard = useUnsavedDraft({ dirty: Boolean(convertingItemId && JSON.stringify([conversionDestination, conversionDate]) !== conversionBaseline), saving: busy === "conversion", onSave: saveConversionDraft, onDiscard: () => { setConvertingItemId(null); setPlanningError(""); } });
  const convertBrainItem = async (event: FormEvent) => { event.preventDefault(); await saveConversionDraft(); };

  const openInboxEditor = (taskId: string) => draftNavigation.request(() => {
    const task = snapshot.tasks.find((item) => item.id === taskId);
    if (!task) return;
    closeListEditors(); setPlanningError(""); setEditingInboxTaskId(task.id);
    const draft = { title: task.title, date: task.date ?? "", goalId: task.goalId ?? "", projectId: task.projectId ?? "" };
    setInboxEdit(draft); setInboxBaseline(JSON.stringify(draft));
  });
  const saveInboxDraft = async (): Promise<boolean> => {
    if (!editingInboxTaskId || !inboxEdit.title.trim()) { setPlanningError(m("preparation.error")); return false; }
    if (inboxEdit.date && !canPlanDate(inboxEdit.date)) { setPlanningError(m("space.trialPlanningLimit")); return false; }
    setPlanningError("");
    if (!await runSave("inbox", () => planner.updateTask(editingInboxTaskId, inboxEdit))) return false;
    inboxGuard.markSaved(); setEditingInboxTaskId(null);
    setMessage(inboxEdit.date ? m("space.message.actionScheduled", { date: inboxEdit.date }) : m("space.message.inboxUpdated"));
    return true;
  };
  const inboxGuard = useUnsavedDraft({ dirty: Boolean(editingInboxTaskId && JSON.stringify(inboxEdit) !== inboxBaseline), saving: busy === "inbox", onSave: saveInboxDraft, onDiscard: () => { setEditingInboxTaskId(null); setPlanningError(""); } });
  const saveInboxEdit = async (event: FormEvent) => { event.preventDefault(); await saveInboxDraft(); };

  const addWorkout = async (event: FormEvent) => {
    event.preventDefault();
    if (!exercise.trim()) return;
    await planner.saveWorkout({ date: fitnessDate, exercise, sets, reps, weight, goal: m("space.fitness.weeklyProgress") });
    setExercise("");
  };

  const addMeal = async (event: FormEvent) => {
    event.preventDefault();
    await planner.saveMeal({ date: fitnessDate, name: mealName, calories, protein, carbs, fat });
    setMealName(m("space.fitness.mealName", { count: (selectedNutrition?.meals.length ?? 0) + 2 }));
  };

  const saveBody = async (event: FormEvent) => {
    event.preventDefault();
    await planner.saveBodyCheckIn({ date: fitnessDate, weight: bodyWeight || undefined, waist: waist || undefined, hip: hip || undefined, photoDataUrl: bodyPhoto });
    setMessage(m("space.message.bodySaved"));
  };

  const bodyPhotoChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try { setBodyPhoto(await fileToDataUrl(file)); } catch { setMessage(m("space.message.photoUnreadable")); }
  };

  if (requestedTab === "calendar") {
    const canonicalParams = new URLSearchParams(searchParams);
    canonicalParams.set("tab", "events");
    return <Navigate to={{ pathname: location.pathname, search: `?${canonicalParams}`, hash: location.hash }} state={location.state} replace />;
  }

  return (
    requestedTab === "fitness" ? <Navigate to="/app/health" replace /> :
    <div className="page-stack life-hub-page" data-i18n-explicit="true">
      {tab !== "lists" && <Link className="button button--ghost" to="/app/more">{m("more.title")}</Link>}
      <SectionHeading eyebrow={m(tab === "lists" ? "space.header.lists.eyebrow" : "space.header.tools.eyebrow")} title={m(tab === "lists" ? "space.header.lists.title" : "space.header.tools.title")} description={m(tab === "lists" ? "space.header.lists.description" : "space.header.tools.description")} action={tab === "lists" ? <Button onClick={openInboxCapture}><Plus size={16} /> {m("space.quickCapture")}</Button> : undefined} />
      {toolTabs.some((item) => item.id === tab) && <nav className="life-hub-tabs" aria-label={m("space.tools.label")}>{toolTabs.map((item) => <button type="button" key={item.id} className={tab === item.id ? "is-active" : ""} aria-current={tab === item.id ? "page" : undefined} onClick={() => selectTab(item.id)}>{m(item.labelKey)}</button>)}</nav>}
      {message && <div className="inline-message" role="status">{message}</div>}
      {planningError && <div className="inline-message" role="alert">{planningError}</div>}


      {tab === "lists" && <>
        <Card className="brain-universal-capture"><div><p className="eyebrow">{m("space.inbox.capture.eyebrow")}</p><h2>{m("space.inbox.capture.title")}</h2><p>{m("space.inbox.capture.description")}</p></div><Button onClick={openInboxCapture}><Plus size={16} /> {m("space.inbox.capture.action")}</Button></Card>
        {inboxTasks.length > 0 && <Card className="brain-list brain-inbox-list"><header><div><h3>{m("space.inbox.unclassified")}</h3><small>{m("space.inbox.count", { count: inboxTasks.length })}</small></div></header>{inboxTasks.map((task) => {
          const readOnly = Boolean(task.date && !canPlanDate(task.date));
          return editingInboxTaskId === task.id ? <form className="brain-item-editor" key={task.id} onSubmit={saveInboxEdit}><input disabled={Boolean(busy)} autoFocus required value={inboxEdit.title} onChange={(event) => setInboxEdit({ ...inboxEdit, title: event.target.value })} aria-label={m("space.inbox.editCapture")} /><input disabled={Boolean(busy)} type="date" min={dateBounds ? (today > dateBounds.min ? today : dateBounds.min) : today} max={dateBounds?.max} value={inboxEdit.date} onChange={(event) => { setPlanningError(""); setInboxEdit({ ...inboxEdit, date: event.target.value }); }} aria-label={m("space.inbox.captureDate")} /><select disabled={Boolean(busy)} value={inboxEdit.goalId} onChange={(event) => setInboxEdit({ ...inboxEdit, goalId: event.target.value })} aria-label={m("space.field.goal")}><option value="">{m("space.field.noGoal")}</option>{snapshot.goals.filter((goal) => goal.status === "active").map((goal) => <option key={goal.id} value={goal.id}>{goal.title}</option>)}</select><select disabled={Boolean(busy)} value={inboxEdit.projectId} onChange={(event) => setInboxEdit({ ...inboxEdit, projectId: event.target.value })} aria-label={m("space.field.project")}><option value="">{m("space.field.noProject")}</option>{snapshot.projects.filter((project) => project.status === "active").map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select><div><button disabled={Boolean(busy)} type="submit"><Save size={14} /> {m("space.action.save")}</button><button disabled={Boolean(busy)} type="button" onClick={() => inboxGuard.request(() => setEditingInboxTaskId(null))}><X size={14} /> {m("space.action.cancel")}</button></div></form> : <div className="brain-item" id={`captured-task-${task.id}`} tabIndex={-1} key={task.id}><button type="button" disabled={readOnly} title={readOnly ? m("space.readOnly") : undefined} onClick={() => void planner.toggleTask(task.id)} aria-label={readOnly ? m("space.readOnly") : m("space.action.completeNamed", { name: task.title })}><Circle size={14} /></button><div><strong>{task.title}</strong><small>{m("space.inbox.capturedNoDate")}</small></div><button type="button" disabled={readOnly} title={readOnly ? m("space.readOnly") : undefined} onClick={() => openInboxEditor(task.id)} aria-label={readOnly ? m("space.readOnly") : m("space.action.organizeNamed", { name: task.title })}><Pencil size={14} /></button></div>;
        })}</Card>}
        <nav className="brain-filters" aria-label={m("space.lists.filterLabel")}>{(["all", ...Object.keys(listLabelKeys)] as Array<"all" | BrainDumpType>).map((type) => <button type="button" key={type} className={listFilter === type ? "is-active" : ""} aria-pressed={listFilter === type} onClick={() => draftNavigation.request(() => setListFilter(type))}>{type === "all" ? m("space.lists.all") : m(listLabelKeys[type])}</button>)}</nav>
        <Card className="brain-list brain-legacy-list"><header><div><h3>{listFilter === "all" ? m("space.lists.organized") : m(listLabelKeys[listFilter])}</h3><small>{m("space.lists.openCount", { count: visibleBrainItems.filter((item) => item.status !== "completed" && item.status !== "released").length })}</small></div><Button type="button" disabled={Boolean(busy)} onClick={openItemCreation}><Plus size={16} aria-hidden="true" /> {m("space.lists.add")}</Button></header>{creatingItem && renderItemEditor(true)}{visibleBrainItems.map((item) => {
          const readOnly = Boolean(item.tentativeDate && !canPlanTentativeDate(item.tentativeDate));
          if (editingItemId === item.id) return renderItemEditor();
          if (convertingItemId === item.id) return <form className="brain-item-editor brain-convert-editor" key={item.id} onSubmit={convertBrainItem}><strong>{m("space.lists.convertNamed", { name: item.title })}</strong><label><span>{m("space.lists.destination")}</span><select disabled={Boolean(busy)} value={conversionDestination} onChange={(event) => { const destination = event.target.value as typeof conversionDestination; setPlanningError(""); setConversionDestination(destination); setConversionDate(destination === "monthly" ? today.slice(0, 7) : today); }}><option value="daily">{m("space.destination.today")}</option><option value="weekly">{m("space.destination.week")}</option><option value="monthly">{m("space.destination.month")}</option></select></label><label><span>{m(conversionDestination === "monthly" ? "space.date.month" : "space.date.day")}</span><input disabled={Boolean(busy)} type={conversionDestination === "monthly" ? "month" : "date"} min={conversionDestination === "monthly" ? (monthBounds && today.slice(0, 7) < monthBounds.min ? monthBounds.min : today.slice(0, 7)) : (dateBounds && today < dateBounds.min ? dateBounds.min : today)} max={conversionDestination === "monthly" ? monthBounds?.max : dateBounds?.max} value={conversionDate} onChange={(event) => { setPlanningError(""); setConversionDate(event.target.value); }} /></label><small>{m("space.lists.convertDescription")}</small><div><button disabled={Boolean(busy)} type="submit"><Save size={14} /> {m("space.lists.confirmDestination")}</button><button disabled={Boolean(busy)} type="button" onClick={() => conversionGuard.request(() => setConvertingItemId(null))}><X size={14} /> {m("space.action.cancel")}</button></div></form>;
          const status = item.status === "completed" ? m("space.tasks.status.completed") : item.convertedTaskId ? m("space.lists.convertedTo", { destination: m(item.destination === "monthly" ? "space.destination.month" : item.destination === "weekly" ? "space.destination.week" : "space.destination.today") }) : m(item.status === "planned" ? "space.lists.status.organized" : "space.lists.status.captured");
          const date = item.tentativeDate ? m("space.lists.dateValue", { kind: m(item.tentativeDate.length === 7 ? "space.date.month" : "space.date.date"), date: item.tentativeDate }) : m("space.date.flexible");
          return <div className={`brain-item is-${item.status}`} key={item.id}><button type="button" disabled={readOnly} title={readOnly ? m("space.readOnly") : undefined} onClick={() => void planner.updateBrainDumpItem(item.id, { status: item.status === "completed" ? "idea" : "completed" })} aria-label={readOnly ? m("space.readOnly") : m(item.status === "completed" ? "space.action.reopenNamed" : "space.action.completeNamed", { name: item.title })}>{item.status === "completed" ? <Check size={14} /> : <Circle size={14} />}</button><div><strong>{item.title}</strong><small>{m("space.lists.metadata", { status, date })}</small></div><button type="button" disabled={readOnly} title={readOnly ? m("space.readOnly") : undefined} onClick={() => openItemEditor(item.id)} aria-label={readOnly ? m("space.readOnly") : m("space.action.editNamed", { name: item.title })}><Pencil size={14} /></button><button type="button" disabled={readOnly} title={readOnly ? m("space.readOnly") : undefined} onClick={() => openConversion(item.id)} aria-label={readOnly ? m("space.readOnly") : m("space.action.convertNamed", { name: item.title })}><CalendarDays size={14} /></button><button type="button" disabled={readOnly} title={readOnly ? m("space.readOnly") : undefined} onClick={() => void planner.updateBrainDumpItem(item.id, { status: "released" })} aria-label={readOnly ? m("space.readOnly") : m("space.action.releaseNamed", { name: item.title })}>×</button></div>;
        })}{!visibleBrainItems.length && <p className="brain-empty">{m("space.lists.empty")}</p>}</Card>
      </>}

      {tab === "routines" && <div className="hub-two-column"><Card className="hub-form-card"><Sun size={24} /><p className="eyebrow">{m(editingRoutineId ? "space.routine.edit" : "space.routine.new")}</p><h2>{m("space.routine.title")}</h2><form onSubmit={addRoutine}><label className="form-field"><span>{m("space.routine.name")}</span><input disabled={busy === "routine"} value={routineName} onChange={(event) => setRoutineName(event.target.value)} /></label><label className="form-field"><span>{m("space.routine.period")}</span><select disabled={busy === "routine"} value={routinePeriod} onChange={(event) => setRoutinePeriod(event.target.value as typeof routinePeriod)}><option value="am">{m("space.routine.period.am")}</option><option value="afternoon">{m("space.routine.period.afternoon")}</option><option value="pm">{m("space.routine.period.pm")}</option></select></label><label className="form-field"><span>{m("space.routine.steps")}</span><textarea disabled={busy === "routine"} rows={7} value={routineSteps} onChange={(event) => setRoutineSteps(event.target.value)} placeholder={m("space.routine.steps.placeholder")} /></label><div className="modal__actions"><Button type="submit" loading={busy === "routine"}>{m("space.routine.save")}</Button>{editingRoutineId && <Button type="button" variant="ghost" disabled={busy === "routine"} onClick={() => routineGuard.request(resetRoutine)}>{m("space.action.cancel")}</Button>}</div></form></Card><div className="routine-grid">{snapshot.routines.map((routine) => <Card className="routine-card" key={routine.id}><span>{routine.period === "am" ? <Sun size={20} /> : routine.period === "pm" ? <MoonStar size={20} /> : <Sparkles size={20} />}</span><Badge tone="rose">{m(routine.period === "am" ? "space.routine.badge.am" : routine.period === "pm" ? "space.routine.badge.pm" : "space.routine.badge.afternoon")}</Badge><button type="button" className="routine-card__edit" onClick={() => editRoutine(routine.id)} aria-label={m("space.action.editNamed", { name: routine.name })}><Pencil size={15} /></button><h2>{routine.name}</h2>{routine.steps.map((step, index) => <p key={step.id}><i>{index + 1}</i>{step.title}</p>)}</Card>)}</div></div>}

      {tab === "fitness" && !snapshot.profile?.fitnessEnabled && <Card className="fitness-gate"><span><Dumbbell size={29} /></span><p className="eyebrow">{m("space.fitness.gate.eyebrow")}</p><h1>{m("space.fitness.gate.title")}</h1><p>{m("space.fitness.gate.description")}</p><Button onClick={() => planner.updateProfileSettings({ fitnessEnabled: true })}>{m("space.fitness.gate.action")}</Button></Card>}

      {tab === "fitness" && snapshot.profile?.fitnessEnabled && <>
        <div className="fitness-header"><div><p className="eyebrow">{m("space.fitness.header.eyebrow")}</p><h2>{m("space.fitness.header.title")}</h2><p>{m("space.fitness.header.week", { start: formatDate(fitnessWeekStart, { dateStyle: "medium" }), end: formatDate(fitnessWeekEnd, { dateStyle: "medium" }) })}</p></div><div className="fitness-header__actions"><label className="form-field"><span>{m("space.fitness.entryDate")}</span><input type="date" value={fitnessDate} onChange={(event) => selectFitnessDate(event.target.value)} /></label>{fitnessDate !== today && <Button variant="secondary" onClick={() => selectFitnessDate(today)}>{m("space.fitness.backToday")}</Button>}<Button variant="ghost" onClick={() => planner.updateProfileSettings({ fitnessEnabled: false })}>{m("space.fitness.hide")}</Button></div></div>
        <div className="fitness-summary" aria-label={m("space.fitness.summary.label")}>
          <Card><span>{m("space.fitness.summary.sessions")}</span><strong>{weeklyWorkoutLogs.length}</strong><small>{m("space.fitness.summary.sessions.note")}</small></Card>
          <Card><span>{m("space.fitness.summary.exercises")}</span><strong>{weeklyExerciseCount}</strong><small>{m("space.fitness.summary.exercises.note")}</small></Card>
          <Card><span>{m("space.fitness.summary.meals")}</span><strong>{selectedNutrition?.meals.length ?? 0}</strong><small>{m("space.fitness.kcalRecorded", { value: dailyMacros.calories })}</small></Card>
          <Card><span>{m("space.fitness.summary.latest")}</span><strong>{selectedBodyCheckIn?.weight ? m("space.fitness.kg", { value: selectedBodyCheckIn.weight }) : "—"}</strong><small>{formatDate(fitnessDate, { dateStyle: "medium" })}</small></Card>
        </div>
        <div className="fitness-grid">
          <Card className="hub-form-card fitness-log-card"><div className="fitness-card-heading"><span><Dumbbell size={22} /></span><div><p className="eyebrow">{m("space.fitness.workout.eyebrow")}</p><h2>{m("space.fitness.workout.title")}</h2></div></div><form onSubmit={addWorkout}><label className="form-field"><span>{m("space.fitness.workout.exercise")}</span><input value={exercise} onChange={(event) => setExercise(event.target.value)} placeholder={m("space.fitness.workout.placeholder")} /></label><div className="mini-field-grid"><label className="form-field"><span>{m("space.fitness.workout.sets")}</span><input type="number" min="1" value={sets} onChange={(event) => setSets(Number(event.target.value))} /></label><label className="form-field"><span>{m("space.fitness.workout.reps")}</span><input type="number" min="1" value={reps} onChange={(event) => setReps(Number(event.target.value))} /></label><label className="form-field"><span>{m("space.fitness.workout.weight")}</span><input type="number" min="0" step="0.5" value={weight} onChange={(event) => setWeight(Number(event.target.value))} /></label></div><Button type="submit">{m("space.fitness.workout.add")}</Button></form><div className="fitness-log-list">{selectedWorkout?.exercises.map((item) => <div className="workout-row" key={item.id}><strong>{item.name}</strong><span>{m("space.fitness.workout.values", { sets: item.sets, reps: item.reps, weight: item.weight })}</span></div>)}{!selectedWorkout?.exercises.length && <p className="fitness-empty">{m("space.fitness.workout.empty")}</p>}</div></Card>
          <Card className="hub-form-card fitness-log-card"><div className="fitness-card-heading"><span><Utensils size={22} /></span><div><p className="eyebrow">{m("space.fitness.nutrition.eyebrow")}</p><h2>{m("space.fitness.nutrition.title")}</h2></div></div><form onSubmit={addMeal}><label className="form-field"><span>{m("space.fitness.nutrition.meal")}</span><input value={mealName} onChange={(event) => setMealName(event.target.value)} /></label><div className="mini-field-grid mini-field-grid--four"><label className="form-field"><span>{m("space.fitness.nutrition.kcal")}</span><input type="number" min="0" value={calories} onChange={(event) => setCalories(Number(event.target.value))} /></label><label className="form-field"><span>{m("space.fitness.nutrition.protein")}</span><input type="number" min="0" value={protein} onChange={(event) => setProtein(Number(event.target.value))} /></label><label className="form-field"><span>{m("space.fitness.nutrition.carbs")}</span><input type="number" min="0" value={carbs} onChange={(event) => setCarbs(Number(event.target.value))} /></label><label className="form-field"><span>{m("space.fitness.nutrition.fat")}</span><input type="number" min="0" value={fat} onChange={(event) => setFat(Number(event.target.value))} /></label></div><Button type="submit">{m("space.fitness.nutrition.addMeal")}</Button></form><div className="macro-summary"><span>{m("space.fitness.kcal", { value: dailyMacros.calories })}</span><span>{m("space.fitness.proteinShort", { value: dailyMacros.protein })}</span><span>{m("space.fitness.carbsShort", { value: dailyMacros.carbs })}</span><span>{m("space.fitness.fatShort", { value: dailyMacros.fat })}</span></div><div className="meal-total">{selectedNutrition?.meals.map((meal) => <p key={meal.id}><span>{meal.name}</span><strong>{m("space.fitness.mealSummary", { calories: meal.calories ?? 0, protein: meal.protein ?? 0 })}</strong></p>)}{!selectedNutrition?.meals.length && <p className="fitness-empty">{m("space.fitness.nutrition.empty")}</p>}</div></Card>
          <Card className="hub-form-card"><Camera size={22} /><h2>{m("space.fitness.body.title")}</h2><form onSubmit={saveBody}><div className="mini-field-grid"><label className="form-field"><span>{m("space.fitness.body.weight")}</span><input type="number" min="0" step="0.1" value={bodyWeight || ""} onChange={(event) => setBodyWeight(Number(event.target.value))} /></label><label className="form-field"><span>{m("space.fitness.body.waist")}</span><input type="number" min="0" step="0.1" value={waist || ""} onChange={(event) => setWaist(Number(event.target.value))} /></label><label className="form-field"><span>{m("space.fitness.body.hip")}</span><input type="number" min="0" step="0.1" value={hip || ""} onChange={(event) => setHip(Number(event.target.value))} /></label></div><label className="upload-tile"><Camera size={20} /><span>{bodyPhoto ? m("space.fitness.body.photoReady") : m("space.fitness.body.photoAdd")}</span><input className="sr-only" type="file" accept="image/*" onChange={bodyPhotoChange} /></label><Button type="submit">{m("space.fitness.body.save")}</Button></form>{snapshot.bodyCheckIns.slice(0, 4).map((item) => <p className="body-history" key={item.id}><span>{formatDate(item.date, { dateStyle: "medium" })}</span><strong>{item.weight ? m("space.fitness.kg", { value: item.weight }) : m("space.fitness.body.noWeight")}</strong></p>)}</Card>
        </div>
      </>}

      {tab === "challenges" && <ChallengesPage planner={planner} embedded />}

      {tab === "vision" && <><Card className="vision-board-toolbar"><form onSubmit={addVisionItem}><label className="form-field"><span>{m("space.vision.quote")}</span><input disabled={busy === "vision" || imageLoading} value={quote} onChange={(event) => setQuote(event.target.value)} placeholder={m("space.vision.quote.placeholder")} /></label><label className="button button--secondary"><ImagePlus size={16} /> {visionImage ? m("space.vision.changeImage") : m("space.vision.chooseImage")}<input ref={visionUpload} disabled={busy === "vision" || imageLoading} className="sr-only" type="file" accept="image/*" onChange={uploadVisionImage} /></label>{visionImage && <figure className="vision-upload-preview"><img src={visionImage} alt={m("space.vision.previewAlt")} /><figcaption>{m("space.vision.imageReady")}</figcaption></figure>}<label className="vision-reminder-control"><input disabled={busy === "vision" || imageLoading} type="checkbox" checked={visionReminder} onChange={(event) => setVisionReminder(event.target.checked)} /> {m("space.vision.reminders")}</label>{visionReminder && <label className="form-field"><span>{m("space.vision.frequency")}</span><select disabled={busy === "vision" || imageLoading} value={visionFrequency} onChange={(event) => setVisionFrequency(event.target.value as typeof visionFrequency)} aria-label={m("space.vision.frequencyLabel")}><option value="daily">{m("space.vision.frequency.daily")}</option><option value="weekly">{m("space.vision.frequency.weekly")}</option><option value="monthly">{m("space.vision.frequency.monthly")}</option><option value="quarterly">{m("space.vision.frequency.quarterly")}</option></select></label>}<Button type="submit" loading={busy === "vision"} disabled={imageLoading}><Plus size={16} /> {m("space.vision.add")}</Button></form>{visionReminder && <Button variant="secondary" onClick={enableNotifications}><Bell size={16} /> {m("space.vision.allowNotifications")}</Button>}</Card><div className="vision-board-grid">{snapshot.visionBoardItems.map((item) => <Card className={`vision-board-item vision-board-item--${item.type}`} key={item.id}>{item.type !== "quote" ? <><img src={item.content} alt={item.caption || m("space.vision.itemAlt")} />{item.caption && <blockquote>“{item.caption}”</blockquote>}</> : <blockquote>“{item.content}”</blockquote>}<footer><span>{item.caption || m("space.vision.defaultCaption")}</span><button className={item.reminderEnabled ? "is-on" : ""} disabled={busy === "vision"} onClick={() => void runSave("vision", () => planner.toggleVisionReminder(item.id))}><Bell size={14} />{item.reminderEnabled ? m("space.vision.remember", { frequency: m(item.reminderFrequency === "daily" ? "space.vision.frequency.daily" : item.reminderFrequency === "monthly" ? "space.vision.frequency.monthly" : item.reminderFrequency === "quarterly" ? "space.vision.frequency.quarterly" : "space.vision.frequency.weekly") }) : m("space.vision.noReminder")}</button></footer></Card>)}</div></>}

      {tab === "events" && <div className="hub-two-column">
        <Card className="hub-form-card calendar-event-manager">
          <CalendarDays size={22} />
          <p className="eyebrow">{m(editingEventId ? "space.event.edit" : "space.event.new")}</p>
          <h2>{m("space.event.title")}</h2>
          <form onSubmit={addEvent}>
            <div className="calendar-event-fields">
              <label className="form-field form-field--wide"><span>{m("space.event.name")}</span><input disabled={busy === "event"} required value={eventTitle} onChange={(event) => setEventTitle(event.target.value)} placeholder={m("space.event.placeholder")} /></label>
              <label className="form-field"><span>{m("space.event.date")}</span><input disabled={busy === "event"} required type="date" min={dateBounds?.min} max={dateBounds?.max} value={eventDate} onChange={(event) => { setPlanningError(""); setEventDate(event.target.value); if (eventEndDate < event.target.value) setEventEndDate(event.target.value); }} /></label>
              <label className="form-field"><span>{m("calendar.event.endDate")}</span><input disabled={busy === "event"} type="date" min={eventDate} max={dateBounds?.max} value={eventEndDate} onChange={(event) => setEventEndDate(event.target.value)} /></label>
              {!eventAllDay && <><label className="form-field"><span>{m("calendar.event.startTime")}</span><input disabled={busy === "event"} required type="time" value={eventStartTime} onChange={(event) => setEventStartTime(event.target.value)} /></label><label className="form-field"><span>{m("calendar.event.endTime")}</span><input disabled={busy === "event"} required type="time" value={eventEndTime} onChange={(event) => setEventEndTime(event.target.value)} /></label></>}
              <label className="calendar-event-sync-control form-field--wide"><span><input disabled={busy === "event"} type="checkbox" checked={eventAllDay} onChange={(event) => setEventAllDay(event.target.checked)} /> {m("calendar.event.allDay")}</span></label>
              <label className="form-field"><span>{m("space.event.category")}</span><select disabled={busy === "event"} value={eventCategory} onChange={(event) => setEventCategory(event.target.value as typeof eventCategory)}>{Object.entries(eventLabelKeys).map(([value, labelKey]) => <option value={value} key={value}>{m(labelKey)}</option>)}</select></label>
              {calendarIntegration.connected && <label className="form-field"><span>{m("calendar.event.calendar")}</span><select value={selectedEventCalendarId} disabled={busy === "event" || editingPlannerEvent?.calendarProvider === "google"} onChange={(event) => setEventCalendarId(event.target.value)}>{calendarIntegration.snapshot.calendars.filter((item) => item.isVisible && item.isWritable).map((item) => <option value={item.id} key={item.id} data-no-translate="true">{item.name}</option>)}</select></label>}
              {calendarIntegration.connected && <div className="calendar-event-sync-control form-field--wide"><label><input type="checkbox" checked={shouldSyncEventWithGoogle} disabled={busy === "event" || editingPlannerEvent?.calendarProvider === "google"} onChange={(event) => setEventSyncWithGoogle(event.target.checked)} /> {m("calendar.event.sync")}</label><small>{m("calendar.event.syncHint")}</small></div>}
            </div>
            <div className="modal__actions"><Button type="submit" loading={busy === "event" || calendarIntegration.saving}>{m("space.event.save")}</Button>{editingEventId && <Button type="button" variant="ghost" disabled={busy === "event"} onClick={() => eventGuard.request(resetEvent)}>{m("space.action.cancel")}</Button>}</div>
          </form>
          {calendarIntegration.error && <p className="form-error">{m("calendar.error.generic")}</p>}
          <div className="event-list">{
            [
              ...snapshot.events.filter((item) => item.status !== "cancelled").map((item) => ({ key: `local-${item.id}`, local: item, remote: undefined, title: item.title, startDate: item.startDate, startTime: item.startTime ?? item.time, endTime: item.endTime, allDay: item.allDay ?? !(item.startTime ?? item.time), calendarName: item.calendarName, origin: publicConfig.googleCalendarEnabled && item.calendarProvider ? "google" as const : "mbv" as const, syncState: publicConfig.googleCalendarEnabled ? item.syncState : "local" as const, category: item.category })),
              ...calendarIntegration.events.filter((item) => !item.localEventId || !snapshot.events.some((local) => local.id === item.localEventId)).map((item) => ({ key: `remote-${item.id}`, local: undefined, remote: item, title: item.title, startDate: item.startDate, startTime: item.startTime, endTime: item.endTime, allDay: item.allDay, calendarName: item.calendarName, origin: "google" as const, syncState: item.syncState, category: "personal" as const })),
            ].sort((a, b) => `${a.startDate}${a.startTime ?? ""}`.localeCompare(`${b.startDate}${b.startTime ?? ""}`)).map((item) => {
              const readOnly = !canPlanDate(item.startDate);
              const local = item.local;
              return <article key={item.key} className="calendar-event-list-item">
                <span className={`event-dot event-dot--${item.category}`} />
                <div><strong data-no-translate="true" translate="no">{item.title}</strong><small>{formatDate(item.startDate, { dateStyle: "medium" })} · {calendarEventTimeLabel(item, m("calendar.event.allDay"))}</small>{item.origin === "google" && <span className="calendar-origin"><Cloud size={12} aria-hidden="true" /> {item.calendarName || m("calendar.origin.google")}</span>}{item.syncState && item.syncState !== "local" && <span className={`calendar-sync-badge calendar-sync-badge--${item.syncState}`}>{m(item.syncState === "pending" ? "calendar.state.pending" : item.syncState === "synced" ? "calendar.state.synced" : item.syncState === "conflict" ? "calendar.state.conflict" : item.syncState === "reconnect_required" ? "calendar.state.reconnectRequired" : "calendar.state.error")}</span>}</div>
                {local && <div className="calendar-event-list-actions"><button type="button" disabled={readOnly} title={readOnly ? m("space.readOnly") : undefined} onClick={() => editEvent(local.id)} aria-label={readOnly ? m("space.readOnly") : m("space.action.editNamed", { name: item.title })}><Pencil size={14} /></button><button type="button" disabled={readOnly} onClick={() => { if (window.confirm(m(publicConfig.googleCalendarEnabled && local.calendarProvider === "google" ? "calendar.event.deleteConfirm" : "calendar.event.deleteConfirmLocal", { event: item.title }))) void calendarIntegration.deleteEvent(local.id); }} aria-label={m("calendar.event.delete")}><Trash2 size={14} /></button></div>}
                {publicConfig.googleCalendarEnabled && local?.syncState === "conflict" && <div className="calendar-conflict-actions"><Button size="sm" variant="outline" onClick={() => void calendarIntegration.resolveConflict(local.id, "google")}>{m("calendar.event.keepGoogle")}</Button><Button size="sm" variant="secondary" onClick={() => void calendarIntegration.resolveConflict(local.id, "mbv")}>{m("calendar.event.keepMbv")}</Button></div>}
              </article>;
            })
          }</div>
        </Card>
        <Card className="all-tasks-card"><p className="eyebrow">{m("space.tasks.eyebrow")}</p><h2>{m("space.tasks.title")}</h2>{snapshot.tasks.map((task) => { const readOnly = Boolean(task.date && !canPlanDate(task.date)); return <div className="all-task-row" key={task.id}><button type="button" disabled={readOnly} title={readOnly ? m("space.readOnly") : undefined} onClick={() => void planner.toggleTask(task.id)} aria-label={readOnly ? m("space.readOnly") : m(task.status === "completed" ? "space.action.reopenNamed" : "space.action.completeNamed", { name: task.title })}>{task.status === "completed" ? <Check size={15} /> : <Circle size={15} />}</button><span>{task.title}</span><Badge tone={task.status === "completed" ? "sage" : task.status === "in_progress" ? "rose" : "neutral"}>{m(task.status === "completed" ? "space.tasks.status.completed" : task.status === "in_progress" ? "space.tasks.status.inProgress" : "space.tasks.status.notStarted")}</Badge></div>; })}</Card>
      </div>}

    </div>
  );
}

function DateChoice({ mode, date, dateBounds, label, onMode, onDate, disabled }: { disabled?: boolean; mode: ListDateMode; date: string; dateBounds: ReturnType<typeof getTrialPlanningDateBounds>; label: string; onMode: (mode: ListDateMode) => void; onDate: (date: string) => void }) {
  const { m } = useI18n();
  return <fieldset disabled={disabled} className="brain-date-choice"><legend>{m("space.date.question")}</legend><div>{(["flexible", "month", "date"] as const).map((option) => <button type="button" key={option} className={mode === option ? "is-active" : ""} aria-pressed={mode === option} onClick={() => onMode(option)}>{m(option === "flexible" ? "space.date.flexible" : option === "month" ? "space.date.month" : "space.date.date")}</button>)}</div>{mode !== "flexible" && <input type={mode === "month" ? "month" : "date"} min={mode === "month" ? dateBounds?.min.slice(0, 7) : dateBounds?.min} max={mode === "month" ? dateBounds?.max.slice(0, 7) : dateBounds?.max} value={date} onChange={(event) => onDate(event.target.value)} aria-label={m("space.date.forItem", { kind: m(mode === "month" ? "space.date.month" : "space.date.date"), label })} />}</fieldset>;
}
