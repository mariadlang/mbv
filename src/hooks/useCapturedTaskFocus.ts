"use client";
import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/** Follow the capture receipt on navigation, without stealing focus on later edits. */
export function useCapturedTaskFocus() {
  const { search, key } = useLocation();
  useEffect(() => {
    const taskId = new URLSearchParams(search).get("task");
    if (!taskId) return;
    const target = document.getElementById(`captured-task-${taskId}`);
    target?.scrollIntoView?.({ block: "center" });
    target?.focus({ preventScroll: true });
  }, [search, key]);
}
