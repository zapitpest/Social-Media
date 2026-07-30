"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  BookOpen,
  GraduationCap,
  LayoutDashboard,
  Moon,
  Repeat,
  Search,
  Sun,
  Timer,
} from "lucide-react";

import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/lessons", label: "Lessons", icon: BookOpen },
  { href: "/revision", label: "Revision", icon: Repeat },
  { href: "/drills", label: "Drills", icon: Timer },
  { href: "/search", label: "Search", icon: Search },
  { href: "/teacher", label: "Teacher", icon: GraduationCap },
];

export function MainNav() {
  const pathname = usePathname();

  return (
    <nav className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--surface-raised)]/85 backdrop-blur">
      <div className="mx-auto flex w-full max-w-6xl items-center gap-2 px-4 py-3 sm:px-6 lg:px-8">
        <Link href="/" className="mr-2 flex items-center gap-2 font-semibold tracking-tight">
          <span lang="ar" className="font-arabic text-lg leading-none text-accent-600">
            عربية
          </span>
          <span className="hidden sm:inline">Arabiyyah</span>
        </Link>

        <div className="flex flex-1 items-center gap-0.5 overflow-x-auto">
          {LINKS.map(({ href, label, icon: Icon }) => {
            const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-accent-100 text-accent-700 dark:bg-accent-900 dark:text-accent-100"
                    : "text-muted hover:bg-[var(--surface-sunken)]",
                )}
              >
                <Icon className="h-4 w-4" aria-hidden />
                <span className="hidden md:inline">{label}</span>
                <span className="md:hidden">{label.slice(0, 4)}</span>
              </Link>
            );
          })}
        </div>

        <ThemeToggle />
      </div>
    </nav>
  );
}

function ThemeToggle() {
  const [dark, setDark] = useState<boolean | null>(null);

  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  const toggle = () => {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("arabiyyah.theme", next ? "dark" : "light");
    setDark(next);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      className="rounded-lg p-2 text-muted transition-colors hover:bg-[var(--surface-sunken)]"
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
    >
      {/* Render nothing distinguishing until mounted, to avoid a hydration mismatch. */}
      {dark === null ? (
        <Sun className="h-4 w-4 opacity-0" aria-hidden />
      ) : dark ? (
        <Sun className="h-4 w-4" aria-hidden />
      ) : (
        <Moon className="h-4 w-4" aria-hidden />
      )}
    </button>
  );
}
