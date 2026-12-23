export type ThemePreference = "light" | "dark" | "system";

export const themePreferences: readonly ThemePreference[] = [
  "system",
  "light",
  "dark",
];
export const themeStorageKey = "pixelutils-theme";
const themeChangeEvent = "pixelutils:theme-change";

export function getThemePreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(themeStorageKey);
    return themePreferences.find((theme) => theme === stored) ?? "system";
  } catch {
    return "system";
  }
}

export function applyTheme(theme: ThemePreference) {
  const root = document.documentElement;
  const resolved =
    theme === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : theme;
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;

  // The browser bars follow the chosen theme, not only the system one.
  const canvas = getComputedStyle(root).getPropertyValue("--canvas").trim();
  document
    .querySelectorAll('meta[name="theme-color"]')
    .forEach((meta) => meta.setAttribute("content", canvas));
}

export function setThemePreference(theme: ThemePreference) {
  try {
    window.localStorage.setItem(themeStorageKey, theme);
  } catch {
    // The choice still applies to this page when storage is unavailable.
  }
  applyTheme(theme);
  window.dispatchEvent(new Event(themeChangeEvent));
}

export function subscribeToTheme(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(themeChangeEvent, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(themeChangeEvent, callback);
  };
}
