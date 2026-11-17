"use client";

import { useEffect, useRef } from "react";
import { useSettings } from "@/providers/SettingsProvider";

/**
 * Loops the host-uploaded theme music while `active` (the host screen uses it
 * during QUESTION). Silent when no track is uploaded or music is turned off in
 * Settings. The URL carries the upload time, so replacing the file busts the cache.
 */
export function useAudioPlayback(active: boolean) {
  const { music, musicFile } = useSettings();
  const src = music.enabled && musicFile ? `/api/settings/music?v=${musicFile.updatedAt}` : null;
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!src) return;
    const audio = new Audio(src);
    audio.loop = true;
    audioRef.current = audio;
    return () => {
      audio.pause();
      audioRef.current = null;
    };
  }, [src]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = music.volume;
    if (active) {
      audio.play().catch((err) => console.log("Audio autoplay blocked:", err));
    } else {
      audio.pause();
      audio.currentTime = 0;
    }
  }, [active, src, music.volume]);
}
