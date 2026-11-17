"use client";

// App settings arrive once per page load from the root layout (server-read from
// D1) and are shared through context. They are NOT polled: changing settings
// takes effect on each screen's next load, which keeps the request budget flat.
import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import { DEFAULT_SETTINGS, type PublicSettings } from "@/lib/settings";
import type { QuizTheme } from "@/lib/types";

const SettingsContext = createContext<PublicSettings>({ ...DEFAULT_SETTINGS, musicFile: null });

export function SettingsProvider({ settings, children }: { settings: PublicSettings; children: ReactNode }) {
  return <SettingsContext.Provider value={settings}>{children}</SettingsContext.Provider>;
}

export function useSettings(): PublicSettings {
  return useContext(SettingsContext);
}

/**
 * The --wtq-* color vars for a view. A quiz's own colors win during its games
 * unless the host turned on "use these colors for every quiz"; with no quiz
 * loaded (lobby, idle TV, login) the app theme applies.
 */
export function useThemeVars(quizTheme: QuizTheme | null): CSSProperties {
  const { theme, overrideQuizColors } = useSettings();
  const colors = quizTheme && !overrideQuizColors ? quizTheme : theme;
  return {
    "--wtq-accent": colors.accent,
    "--wtq-board": colors.board1,
    "--wtq-board2": colors.board2,
    "--wtq-final": colors.boardFinal,
  } as CSSProperties;
}
