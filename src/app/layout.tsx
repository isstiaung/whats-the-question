import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { Anton, Bitter, Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { QueryProvider } from "@/providers/QueryProvider";
import { SettingsProvider } from "@/providers/SettingsProvider";
import { getDb } from "@/lib/db";
import { getSettings } from "@/lib/settings-store";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Display face for big game-show moments (scores, wager clues, headlines).
const anton = Anton({
  variable: "--font-anton",
  weight: "400",
  subsets: ["latin"],
});

// Slab serif for clue/question text — the classic quiz-card feel.
const bitter = Bitter({
  variable: "--font-bitter",
  subsets: ["latin"],
});

// Settings live in D1 and can change at any time, so every page renders per request.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { appName } = await getSettings(await getDb());
  return {
    title: { default: appName, template: `%s · ${appName}` },
    description: "A quiz-show night for your living room: the board on the TV, answers on everyone's phones.",
    // A private game night: strangers only ever reach the sign-in page, so keep it out of search.
    // Don't also block crawlers in robots.txt: they have to load the page to see this.
    robots: { index: false },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const settings = await getSettings(await getDb());
  const { theme } = settings;
  // App-theme colors on <html>: stage/panel/line drive the bg-stage / bg-panel /
  // border-line tokens everywhere; accent/board colors are the defaults that a
  // quiz's own colors override in game (see useThemeVars).
  const themeVars = {
    "--wtq-stage": theme.stage,
    "--wtq-panel": theme.panel,
    "--wtq-line": theme.line,
    "--wtq-accent": theme.accent,
    "--wtq-board": theme.board1,
    "--wtq-board2": theme.board2,
    "--wtq-final": theme.boardFinal,
  } as CSSProperties;
  return (
    <html lang="en" style={themeVars}>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${anton.variable} ${bitter.variable} antialiased`}
      >
        <SettingsProvider settings={settings}>
          <QueryProvider>{children}</QueryProvider>
        </SettingsProvider>
      </body>
    </html>
  );
}
