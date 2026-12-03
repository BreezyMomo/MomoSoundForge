import { useSyncExternalStore } from "react";

const key = "soundforge.autoAudition.v1";
const listeners = new Set<() => void>();
let sessionValue: boolean | undefined;

function read() {
  if (sessionValue !== undefined) return sessionValue;
  try { return localStorage.getItem(key) !== "off"; }
  catch { return true; }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function setAutoAuditionPreference(enabled: boolean) {
  sessionValue = enabled;
  try {
    localStorage.setItem(key, enabled ? "on" : "off");
    sessionValue = undefined;
  }
  catch { /* Keep the preference in memory when storage is unavailable. */ }
  listeners.forEach(listener => listener());
}

export function useAutoAuditionPreference() {
  return useSyncExternalStore(subscribe, read, () => true);
}
