"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Clapperboard, FolderKanban, KeyRound, LogOut, Plus, Youtube } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const NAV_ITEMS = [
  { href: "/studio/new", label: "Crear video", icon: Plus },
  { href: "/studio", label: "Mis videos", icon: FolderKanban },
  { href: "/social", label: "Canal YouTube", icon: Youtube },
  { href: "/settings", label: "APIs", icon: KeyRound },
];

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();

  async function handleLogout() {
    const supabase = createSupabaseBrowserClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/70 bg-vf-canvas/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link
          href="/studio"
          className="flex shrink-0 items-center gap-2.5 rounded-lg py-0.5 pr-1 transition hover:opacity-90"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-vf-tally text-slate-950 shadow-sm shadow-amber-500/20">
            <Clapperboard className="h-4 w-4 stroke-[2.25]" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-display text-base font-bold tracking-tight text-slate-50">
              VideoForge
            </span>
            <span className="hidden rounded bg-vf-elevated px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-300 sm:inline-block">
              9:16
            </span>
          </div>
        </Link>

        <nav
          aria-label="Navegación principal"
          className="flex items-center gap-1 rounded-xl border border-slate-800/80 bg-vf-panel p-1"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/studio"
                ? pathname === "/studio"
                : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition sm:px-3 sm:text-sm ${
                  active
                    ? "bg-vf-tally text-slate-950 shadow-sm"
                    : "text-slate-300 hover:bg-vf-elevated hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                <span className="whitespace-nowrap">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={handleLogout}
          aria-label="Cerrar sesión"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-800 bg-vf-panel px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-700 hover:bg-vf-elevated hover:text-white sm:px-3"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Salir</span>
        </button>
      </div>
    </header>
  );
}
