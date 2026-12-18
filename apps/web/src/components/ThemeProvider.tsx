"use client";

import { Moon, Sun } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type ThemeMode = "light" | "dark";

interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
}

const STORAGE_KEY = "chronomesh-theme";

const ThemeContext = createContext<ThemeContextValue>({
  theme: "light",
  setTheme: () => {},
  toggleTheme: () => {},
});

function applyThemeToDocument(mode: ThemeMode) {
  const root = document.documentElement;
  if (mode === "dark") {
    root.classList.add("dark");
    root.dataset.theme = "dark";
    root.style.colorScheme = "dark";
  } else {
    root.classList.remove("dark");
    root.dataset.theme = "light";
    root.style.colorScheme = "light";
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>("light");

  useEffect(() => {
    const isDark = document.documentElement.classList.contains("dark");
    setThemeState(isDark ? "dark" : "light");
  }, []);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    applyThemeToDocument(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage errors in restricted private contexts
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: ThemeMode = prev === "dark" ? "light" : "dark";
      applyThemeToDocument(next);
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({ theme, setTheme, toggleTheme }),
    [theme, setTheme, toggleTheme],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

interface ThemeToggleProps {
  variant?: "nav" | "compact";
  className?: string;
}

export function ThemeToggle({
  variant = "nav",
  className = "",
}: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";

  if (variant === "compact") {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
        title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
        className={`flex h-7 cursor-pointer items-center gap-1.5 border border-[var(--line)] bg-[var(--paper)] px-2 font-mono text-[10px] font-medium text-[var(--body)] transition-all duration-200 hover:border-[var(--cobalt)] hover:text-[var(--ink)] ${className}`}
      >
        {isDark ? (
          <Sun className="h-3.5 w-3.5 text-[var(--amber)]" aria-hidden="true" />
        ) : (
          <Moon
            className="h-3.5 w-3.5 text-[var(--cobalt)]"
            aria-hidden="true"
          />
        )}
        <span className="hidden sm:inline">{isDark ? "Light" : "Dark"}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
      className={`group relative inline-flex h-[38px] cursor-pointer items-center gap-2 rounded-full border border-[var(--line-strong)] bg-[var(--paper)]/90 px-3 font-mono text-[11px] font-medium text-[var(--ink)] backdrop-blur-md transition-all duration-300 hover:border-[var(--cobalt)] ${className}`}
    >
      <span className="relative flex h-4 w-4 items-center justify-center overflow-hidden">
        <Sun
          className={`absolute h-3.5 w-3.5 text-[var(--amber)] transition-all duration-300 ${
            isDark
              ? "translate-y-0 rotate-0 opacity-100"
              : "translate-y-4 rotate-90 opacity-0"
          }`}
          aria-hidden="true"
        />
        <Moon
          className={`absolute h-3.5 w-3.5 text-[var(--cobalt)] transition-all duration-300 ${
            isDark
              ? "-translate-y-4 -rotate-90 opacity-0"
              : "translate-y-0 rotate-0 opacity-100"
          }`}
          aria-hidden="true"
        />
      </span>
      <span className="hidden tracking-wide uppercase sm:inline">
        {isDark ? "Dark" : "Light"}
      </span>
    </button>
  );
}
