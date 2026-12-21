"use client";

import { useEffect } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

interface DesktopSessionPayload {
  access_token: string;
  refresh_token: string;
  user_id: string;
}

declare global {
  interface Window {
    desktopSession?: {
      syncSession: (session: DesktopSessionPayload | null) => Promise<{ synced: boolean }>;
    };
  }
}

/**
 * Syncs the signed-in user's Supabase JWT with the embedded Desktop worker
 * so multi-user Desktop installs run strictly under RLS without SUPABASE_SECRET_KEY.
 */
export function DesktopSessionSync() {
  useEffect(() => {
    const bridge = typeof window !== "undefined" ? window.desktopSession : undefined;
    if (!bridge) return;

    const supabase = createSupabaseBrowserClient();

    const pushSession = (
      session: {
        access_token?: string;
        refresh_token?: string;
        user?: { id?: string } | null;
      } | null,
    ) => {
      if (session?.access_token && session?.refresh_token && session?.user?.id) {
        void bridge.syncSession({
          access_token: session.access_token,
          refresh_token: session.refresh_token,
          user_id: session.user.id,
        });
      } else {
        void bridge.syncSession(null);
      }
    };

    void supabase.auth.getSession().then(({ data }) => {
      pushSession(data.session ?? null);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      pushSession(session ?? null);
    });

    return () => {
      subscription.subscription.unsubscribe();
    };
  }, []);

  return null;
}
