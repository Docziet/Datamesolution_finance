import { createContext, useContext, useEffect, useState } from "react";

export const CANVAS_THEMES = [
  {
    id: "aurora",
    name: "Aurora Indigo",
    desc: "Royal indigo, soft gold & emerald glow",
    swatchLight: "linear-gradient(135deg, #eef2ff 0%, #f5f3ff 48%, #ecfdf5 100%)",
    swatchDark: "linear-gradient(135deg, #0b1120 0%, #1e1b4b 52%, #064e3b 100%)",
    accent: "#4f46e5",
  },
  {
    id: "emerald",
    name: "Emerald Wealth",
    desc: "Private-banking teal, emerald & champagne",
    swatchLight: "linear-gradient(135deg, #ecfdf5 0%, #f0fdfa 52%, #fefce8 100%)",
    swatchDark: "linear-gradient(135deg, #052e2b 0%, #0b1824 55%, #1e293b 100%)",
    accent: "#059669",
  },
  {
    id: "sovereign",
    name: "Warm Sovereign",
    desc: "Warm alabaster, amber gold & slate indigo",
    swatchLight: "linear-gradient(135deg, #fffbeb 0%, #f8fafc 50%, #eef2ff 100%)",
    swatchDark: "linear-gradient(135deg, #1c1917 0%, #111827 52%, #1e1b4b 100%)",
    accent: "#d97706",
  },
  {
    id: "minimal",
    name: "Clean Mist",
    desc: "Refined cool slate with crisp hairline depth",
    swatchLight: "linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%)",
    swatchDark: "linear-gradient(135deg, #090d16 0%, #0f172a 100%)",
    accent: "#475569",
  },
];

const VALID_CANVAS = new Set(CANVAS_THEMES.map((c) => c.id));
const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(() => {
    if (typeof window === "undefined") return "light";
    return window.localStorage.getItem("dm_theme") || "light";
  });

  const [canvasTheme, setCanvasThemeState] = useState(() => {
    if (typeof window === "undefined") return "aurora";
    const stored = window.localStorage.getItem("dm_canvas_theme");
    return stored && VALID_CANVAS.has(stored) ? stored : "aurora";
  });

  const [canvasPattern, setCanvasPattern] = useState(() => {
    if (typeof window === "undefined") return true;
    const stored = window.localStorage.getItem("dm_canvas_pattern");
    return stored === null ? true : stored === "on";
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") root.classList.add("dark");
    else root.classList.remove("dark");
    try {
      window.localStorage.setItem("dm_theme", theme);
    } catch {
      // Ignore storage failures
    }
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-canvas-theme", canvasTheme);
    try {
      window.localStorage.setItem("dm_canvas_theme", canvasTheme);
    } catch {
      // Ignore storage failures
    }
  }, [canvasTheme]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-canvas-pattern", canvasPattern ? "on" : "off");
    try {
      window.localStorage.setItem("dm_canvas_pattern", canvasPattern ? "on" : "off");
    } catch {
      // Ignore storage failures
    }
  }, [canvasPattern]);

  const setCanvasTheme = (next) => {
    if (VALID_CANVAS.has(next)) setCanvasThemeState(next);
  };

  const toggleTheme = () => setTheme((t) => (t === "dark" ? "light" : "dark"));

  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme,
        toggleTheme,
        canvasTheme,
        setCanvasTheme,
        canvasPattern,
        setCanvasPattern,
        CANVAS_THEMES,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
