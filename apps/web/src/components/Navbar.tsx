"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Clapperboard, LogOut } from "lucide-react";
import { DesktopUpdateControl } from "@/components/DesktopUpdateControl";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const NAV_ITEMS = [
  { href: "/studio", label: "Studio" },
  { href: "/social", label: "YouTube" },
  { href: "/settings", label: "Configuración" },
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
    <header className="sticky top-0 z-40 border-b border-gray-200 bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-7">
          <Link
            href="/studio"
            className="flex shrink-0 items-center gap-2 text-gray-900 transition hover:opacity-80"
          >
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900 text-white">
              <Clapperboard className="h-3.5 w-3.5 stroke-[2.2]" />
            </div>
            <span className="hidden font-display text-sm font-bold tracking-tight min-[370px]:inline">
              VideoForge
            </span>
          </Link>

          <nav
            aria-label="Navegación principal"
            className="flex min-w-0 items-center gap-0.5 overflow-x-auto sm:gap-1"
          >
            {NAV_ITEMS.map((item) => {
              const active =
                item.href === "/studio"
                  ? pathname.startsWith("/studio") || pathname.startsWith("/projects")
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium transition sm:px-3 sm:text-sm ${
                    active
                      ? "bg-gray-100 font-semibold text-gray-900"
                      : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <DesktopUpdateControl />
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Cerrar sesión"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-100 hover:text-gray-900 sm:px-2.5"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Salir</span>
          </button>
        </div>
      </div>
    </header>
  );
}
