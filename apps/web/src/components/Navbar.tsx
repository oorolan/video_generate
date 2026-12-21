"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Clapperboard, Film, LogOut, Settings, Youtube } from "lucide-react";
import { DesktopUpdateControl } from "@/components/DesktopUpdateControl";
import { clearClientCache, setActiveCacheUser } from "@/lib/desktopClientCache";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const NAV_ITEMS = [
  { href: "/studio", label: "Studio", icon: Film },
  { href: "/social", label: "YouTube", icon: Youtube },
  { href: "/settings", label: "Configuración", icon: Settings },
];

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();

  async function handleLogout() {
    setActiveCacheUser(null);
    clearClientCache();
    const supabase = createSupabaseBrowserClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <>
      {/* Compact bar for narrow windows (<768px) */}
      <header className="sticky top-0 z-40 border-b border-gray-200 bg-white/95 backdrop-blur-sm md:hidden">
        <div className="flex h-13 items-center justify-between gap-2 px-3 py-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Link
              href="/studio"
              className="flex shrink-0 items-center gap-2 text-gray-900 transition hover:opacity-80"
            >
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900 text-white">
                <Clapperboard className="h-3.5 w-3.5 stroke-[2.2]" />
              </div>
            </Link>

            <nav aria-label="Navegación principal" className="flex min-w-0 items-center gap-1 overflow-x-auto">
              {NAV_ITEMS.map((item) => {
                const active =
                  item.href === "/studio"
                    ? pathname.startsWith("/studio") || pathname.startsWith("/projects")
                    : pathname.startsWith(item.href);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch
                    aria-current={active ? "page" : undefined}
                    className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                      active
                        ? "bg-zinc-900 font-semibold text-white"
                        : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <DesktopUpdateControl compact />
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Cerrar sesión"
              className="inline-flex shrink-0 items-center rounded-lg p-1.5 text-gray-600 transition hover:bg-gray-100 hover:text-gray-900"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Persistent Desktop App Sidebar Rail (md+) */}
      <aside className="hidden w-[216px] shrink-0 flex-col justify-between border-r border-gray-200 bg-white md:sticky md:top-0 md:flex md:h-screen">
        <div className="flex flex-col gap-6 p-4">
          <Link
            href="/studio"
            className="flex items-center gap-2.5 px-1.5 py-1 text-gray-900 transition hover:opacity-85"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-white shadow-sm">
              <Clapperboard className="h-4 w-4 stroke-[2.2]" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm font-bold leading-tight tracking-tight">
                VideoForge
              </div>
              <div className="text-[11px] font-medium text-gray-500">Studio Desktop</div>
            </div>
          </Link>

          <nav aria-label="Navegación principal" className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/studio"
                  ? pathname.startsWith("/studio") || pathname.startsWith("/projects")
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition ${
                    active
                      ? "bg-zinc-900 font-semibold text-white shadow-sm"
                      : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-col gap-2 border-t border-gray-100 p-3">
          <DesktopUpdateControl />
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Cerrar sesión"
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-gray-600 transition hover:bg-gray-100 hover:text-gray-900"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>
    </>
  );
}
