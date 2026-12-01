// The theme of the UI: as the system is, or always light, or always dark. The choice is saved, and applied as soon as
// this module loads (see `main.tsx`), so that the window opens in it. "system" leaves the page to the system's own
// setting (the `prefers-color-scheme` rule in App.css); "light" and "dark" set `data-theme` on the root, which that rule
// gives way to. Unlike the language and the currency, a new theme needs no reload: it takes effect at once.

export type Theme = "system" | "light" | "dark";

/** The choices, in the order of the settings menu. */
export const THEMES: readonly Theme[] = ["system", "light", "dark"];

const STORAGE_KEY = "fmlibre.theme";

function readTheme(): Theme {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    if (value === "light" || value === "dark") {
      return value;
    }
  } catch {
    // Without storage the theme follows the system.
  }
  return "system";
}

/** The theme in use. */
export let theme: Theme = readTheme();

function applyTheme(): void {
  if (theme === "system") {
    document.documentElement.removeAttribute("data-theme");
  } else {
    document.documentElement.setAttribute("data-theme", theme);
  }
}

applyTheme();

/** Saves and applies a theme, at once and without a reload, so that edits pending in an open profile stay. */
export function setTheme(next: Theme): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Not saved, but still applied until the app closes.
  }
  theme = next;
  applyTheme();
}
