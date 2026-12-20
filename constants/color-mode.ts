/**
 * Light / dark appearance for Neara.
 *
 * The app was designed dark-first: every style is written with dark-mode
 * colours. Light mode is derived from those same styles by a single set of
 * colour rules (`toLightColor`), so both modes stay consistent without
 * maintaining two copies of ~270 colours:
 *
 *  - light text            -> dark text (keeps its hue, so blue-ish grey stays blue-ish)
 *  - dark surfaces/cards   -> light surfaces (cards come out whiter than the page)
 *  - white see-through overlays/borders -> dark see-through overlays/borders
 *  - Neara blue and other vivid colours -> unchanged as backgrounds, darkened when
 *    used as text/icons so they stay readable on white
 *  - text that sits on a solid blue button stays white (`keepColor` option)
 *  - shadows are never changed
 *
 * The user's choice ("system" | "light" | "dark") is persisted; a fresh install
 * starts on "dark". "system" follows the phone setting. The choice is also pushed to the native side with
 * Appearance.setColorScheme so the keyboard, alerts, Apple Maps and the status
 * bar follow it too.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";
import { Appearance, StyleSheet } from "react-native";

export type ColorScheme = "light" | "dark";
export type ColorModePreference = "system" | ColorScheme;

const PREFERENCE_STORAGE_KEY = "neara-color-mode:v1";

// Dark is the default for a fresh install. Once someone picks Auto or Light
// that choice is saved and used from then on.
const DEFAULT_PREFERENCE: ColorModePreference = "dark";
let preference: ColorModePreference = DEFAULT_PREFERENCE;
let systemScheme: ColorScheme = readSystemScheme();
let isHydrated = false;
const listeners = new Set<() => void>();

function readSystemScheme(): ColorScheme {
  try {
    return Appearance.getColorScheme() === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function emit() {
  listeners.forEach((listener) => listener());
}

export function getColorScheme(): ColorScheme {
  return preference === "system" ? systemScheme : preference;
}

export function getColorModePreference(): ColorModePreference {
  return preference;
}

function applyNativeOverride(next: ColorModePreference) {
  try {
    Appearance.setColorScheme(next === "system" ? "unspecified" : next);
  } catch {
    // Not supported on this platform (e.g. some web builds); JS styling still follows.
  }
}

try {
  Appearance.addChangeListener(({ colorScheme }) => {
    // While an override is active the native side reports the override, not the
    // phone setting, so only track the system value when following the system.
    if (preference !== "system") {
      return;
    }

    const next: ColorScheme = colorScheme === "light" ? "light" : "dark";

    if (next !== systemScheme) {
      systemScheme = next;
      emit();
    }
  });
} catch {
  // ignore
}

export async function hydrateColorModePreference() {
  if (isHydrated) {
    return;
  }

  try {
    const stored = await AsyncStorage.getItem(PREFERENCE_STORAGE_KEY);

    if (stored === "light" || stored === "dark" || stored === "system") {
      preference = stored;
    }
  } catch {
    // keep default
  }

  isHydrated = true;

  if (preference !== "system") {
    applyNativeOverride(preference);
  }

  emit();
}

export function setColorModePreference(next: ColorModePreference) {
  if (next === preference) {
    return;
  }

  if (next === "system") {
    preference = next;
    applyNativeOverride("system");
    systemScheme = readSystemScheme();
  } else {
    preference = next;
    applyNativeOverride(next);
  }

  emit();
  AsyncStorage.setItem(PREFERENCE_STORAGE_KEY, next).catch(() => undefined);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useColorScheme(): ColorScheme {
  return useSyncExternalStore(subscribe, getColorScheme, getColorScheme);
}

export function useColorModePreference(): ColorModePreference {
  return useSyncExternalStore(
    subscribe,
    getColorModePreference,
    getColorModePreference,
  );
}

// ---------------------------------------------------------------------------
// Colour rules
// ---------------------------------------------------------------------------

type Rgba = { r: number; g: number; b: number; a: number };
type ColorRole = "text" | "background";

function parseColor(input: string): Rgba | null {
  const value = input.trim().toLowerCase();

  if (value.startsWith("#")) {
    let hex = value.slice(1);

    if (hex.length === 3 || hex.length === 4) {
      hex = hex
        .split("")
        .map((char) => char + char)
        .join("");
    }

    if (hex.length !== 6 && hex.length !== 8) {
      return null;
    }

    const int = Number.parseInt(hex, 16);

    if (Number.isNaN(int)) {
      return null;
    }

    if (hex.length === 6) {
      return { r: (int >> 16) & 255, g: (int >> 8) & 255, b: int & 255, a: 1 };
    }

    return {
      r: (int >>> 24) & 255,
      g: (int >> 16) & 255,
      b: (int >> 8) & 255,
      a: (int & 255) / 255,
    };
  }

  const match = value.match(/^rgba?\(([^)]+)\)$/);

  if (!match) {
    return null;
  }

  const parts = match[1].split(",").map((part) => Number.parseFloat(part));

  if (parts.length < 3 || parts.some((part) => Number.isNaN(part))) {
    return null;
  }

  return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
}

function rgbToHsl({ r, g, b }: Rgba) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);

    if (max === rn) {
      h = (gn - bn) / d + (gn < bn ? 6 : 0);
    } else if (max === gn) {
      h = (bn - rn) / d + 2;
    } else {
      h = (rn - gn) / d + 4;
    }

    h /= 6;
  }

  return { h, s, l };
}

function hslToRgb(h: number, s: number, l: number) {
  if (s === 0) {
    const v = Math.round(l * 255);
    return { r: v, g: v, b: v };
  }

  const hue = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;

  return {
    r: Math.round(hue(p, q, h + 1 / 3) * 255),
    g: Math.round(hue(p, q, h) * 255),
    b: Math.round(hue(p, q, h - 1 / 3) * 255),
  };
}

function relativeLuminance({ r, g, b }: { r: number; g: number; b: number }) {
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function formatColor(h: number, s: number, l: number, a: number) {
  const { r, g, b } = hslToRgb(h, s, Math.min(1, Math.max(0, l)));
  const alpha = Math.round(Math.min(1, Math.max(0, a)) * 1000) / 1000;
  return alpha >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const lightColorCache = new Map<string, string>();

/** Convert one dark-design colour to its light-mode partner. */
export function toLightColor(color: string, role: ColorRole = "text"): string {
  const cacheKey = `${role}|${color}`;
  const cached = lightColorCache.get(cacheKey);

  if (cached) {
    return cached;
  }

  const rgba = parseColor(color);

  if (!rgba) {
    // "transparent", named colours, etc.
    lightColorCache.set(cacheKey, color);
    return color;
  }

  const { h, s, l } = rgbToHsl(rgba);
  const { a } = rgba;
  let result: string;

  const isVivid = s >= 0.5 && l >= 0.3 && l <= 0.76;

  if (isVivid) {
    // Brand blue, success green, warning amber, danger red, ...
    if (role === "text" && a >= 0.5) {
      // As text/icon on a light page it needs to be darker to stay readable:
      // darken until it reaches ~4.5:1 contrast against white.
      const sat = Math.min(s, 0.9);
      let nextL = Math.min(l, 0.45);
      while (nextL > 0.15 && relativeLuminance(hslToRgb(h, sat, nextL)) > 0.18) {
        nextL -= 0.02;
      }
      result = formatColor(h, sat, nextL, a);
    } else {
      // Solid buttons keep their colour; see-through tints stay as soft tints.
      result = color;
    }
  } else if (l >= 0.5) {
    // Light text, pale tints and white see-through overlays become dark.
    const nextL = 0.1 + (1 - l) * 0.9;
    result = formatColor(h, Math.min(s, 0.55), nextL, a);
  } else if (a >= 0.999) {
    // Solid dark colours (page background gradient, dark text on light chips).
    const nextL = 0.97 - l * 0.35;
    result = formatColor(h, Math.min(s, 0.5), nextL, a);
  } else if (a >= 0.6) {
    // Translucent dark cards/panels: come out near-white so they lift off the page.
    const nextL = 0.995 - l * 0.15;
    result = formatColor(h, Math.min(s, 0.45), nextL, Math.min(1, a + 0.04));
  } else {
    // Faint dark washes become faint light washes.
    const nextL = 0.99 - l * 0.2;
    result = formatColor(h, Math.min(s, 0.45), nextL, a);
  }

  lightColorCache.set(cacheKey, result);
  return result;
}

const TEXT_COLOR_PROPS = new Set([
  "color",
  "textDecorationColor",
  "textShadowColor",
  "tintColor",
  "overlayColor",
]);

function adaptStyleValue(prop: string, value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }

  if (prop === "shadowColor") {
    return value;
  }

  if (TEXT_COLOR_PROPS.has(prop)) {
    return toLightColor(value, "text");
  }

  if (prop.endsWith("Color")) {
    return toLightColor(value, "background");
  }

  return value;
}

type ThemedStyleOptions = {
  /** Style keys whose text `color` must not change (text on solid accent buttons). */
  keepColor?: readonly string[];
};

function buildLightStyles<T extends Record<string, object>>(
  styles: T,
  options?: ThemedStyleOptions,
): T {
  const keep = new Set(options?.keepColor ?? []);
  const result: Record<string, object> = {};

  for (const [key, style] of Object.entries(styles)) {
    const next: Record<string, unknown> = {};

    for (const [prop, value] of Object.entries(style as Record<string, unknown>)) {
      next[prop] =
        keep.has(key) && TEXT_COLOR_PROPS.has(prop)
          ? value
          : adaptStyleValue(prop, value);
    }

    result[key] = next;
  }

  return result as T;
}

/**
 * Drop-in replacement for StyleSheet.create that serves the dark styles as
 * written, or their light-mode version when the app is in light mode.
 */
type StyleSheetInput = Parameters<typeof StyleSheet.create>[0];

export function createThemedStyles<T extends StyleSheetInput>(
  styles: T & StyleSheetInput,
  options?: ThemedStyleOptions,
): Readonly<T> {
  const dark = StyleSheet.create(styles);
  let light: Readonly<T> | null = null;

  return new Proxy(dark, {
    get(target, key, receiver) {
      if (getColorScheme() === "light" && typeof key === "string") {
        if (!light) {
          light = StyleSheet.create(
            buildLightStyles(styles as Record<string, object>, options) as T &
              StyleSheetInput,
          );
        }

        return (light as Record<string, unknown>)[key];
      }

      return Reflect.get(target, key, receiver);
    },
  }) as Readonly<T>;
}

type ColorInput = string | readonly string[] | Record<string, string | undefined>;

/**
 * Adapt a colour (or a list of gradient colours, or a {true,false} track colour
 * object) used directly in JSX. Text/icon colours by default; pass
 * "background" for fills and gradients.
 */
export function tc<const T extends ColorInput | null | undefined>(
  value: T,
  role: ColorRole = "text",
): T {
  if (getColorScheme() !== "light" || value == null) {
    return value;
  }

  if (typeof value === "string") {
    return toLightColor(value, role) as T;
  }

  if (Array.isArray(value)) {
    return value.map((item) =>
      typeof item === "string" ? toLightColor(item, role) : item,
    ) as unknown as T;
  }

  const mapped: Record<string, string | undefined> = {};
  for (const [key, item] of Object.entries(value as Record<string, string | undefined>)) {
    mapped[key] = typeof item === "string" ? toLightColor(item, role) : item;
  }
  return mapped as T;
}

