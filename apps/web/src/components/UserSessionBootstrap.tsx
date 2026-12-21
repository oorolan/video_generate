"use client";

import { useEffect } from "react";
import { StudioPreferencesSchema, SubtitleStyleSchema } from "@video-gen/shared";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  clearClientCache,
  getActiveCacheUser,
  setActiveCacheUser,
  setClientCache,
} from "@/lib/desktopClientCache";

/**
 * Automatically scopes in-memory caches per authenticated user and preloads
 * their API keys, preferences, and capabilities right after login or account creation.
 */
export function UserSessionBootstrap() {
  useEffect(() => {
    let cancelled = false;
    const supabase = createSupabaseBrowserClient();

    const preloadUserState = async (userId: string | null) => {
      const prevUser = getActiveCacheUser();
      setActiveCacheUser(userId);
      if (!userId || cancelled) return;

      // Force fresh fetch if user changed or first bootstrap
      if (prevUser !== userId) {
        clearClientCache();
      }

      try {
        const [keysRes, prefsRes] = await Promise.all([
          fetch("/api/settings/api-keys"),
          fetch("/api/preferences"),
        ]);
        if (cancelled) return;

        if (keysRes.ok) {
          const keysJson = await keysRes.json();
          setClientCache("settings:keys", {
            migrationRequired: Boolean(keysJson.migrationRequired),
            secrets: keysJson.secrets,
            ids: keysJson.ids,
          });
        }

        if (prefsRes.ok) {
          const pJson = await prefsRes.json();
          if (pJson.preferences) {
            setClientCache("settings:prefs", {
              prefs: {
                ...pJson.preferences,
                default_subtitle_style: SubtitleStyleSchema.parse(
                  pJson.preferences.default_subtitle_style ?? {},
                ),
                studio_settings: StudioPreferencesSchema.parse(
                  pJson.preferences.studio_settings ?? {},
                ),
              },
              capabilities: pJson.capabilities ?? null,
            });
          }
        }
      } catch {
        // Non-fatal: individual pages still fetch their own state on demand
      }
    };

    void supabase.auth.getUser().then(({ data }) => {
      void preloadUserState(data.user?.id ?? null);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      void preloadUserState(session?.user?.id ?? null);
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, []);

  return null;
}
