"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, User } from "lucide-react";

import type { AuthUser } from "@/hooks/auth";

export type NavbarTab = "home" | "api" | "docs";

export interface NavbarProps {
  activeTab?: NavbarTab;
  onLogoClick?: () => void;
  onLoginClick?: () => void;
  isAuthenticated?: boolean;
  user?: AuthUser | null;
  onLogout?: () => void;
}

export default function Navbar({
  activeTab,
  onLogoClick,
  onLoginClick,
  isAuthenticated = false,
  user = null,
  onLogout,
}: NavbarProps) {
  const pathname = usePathname();
  const resolvedTab: NavbarTab =
    activeTab ??
    (pathname === "/api-keys"
      ? "api"
      : pathname === "/docs"
        ? "docs"
        : "home");
  const isApiActive = resolvedTab === "api";
  const isDocsActive = resolvedTab === "docs";

  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  return (
    <header className="sticky top-0 z-30 border-b border-yellow-200/80 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link
          href="/"
          onClick={onLogoClick}
          className="flex items-center focus:outline-none"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/Logo.png"
            alt="Logo"
            className="h-15 w-auto object-contain"
          />
        </Link>

        <nav className="flex items-center gap-2 sm:gap-3">
          <Link
            href="/api-keys"
            aria-current={isApiActive ? "page" : undefined}
            className={`rounded-lg px-3.5 py-2 text-sm transition ${
              isApiActive
                ? "font-semibold text-amber-600 hover:bg-yellow-50"
                : "font-medium text-slate-700 hover:bg-yellow-50 hover:text-slate-950"
            }`}
          >
            API
          </Link>
          <Link
            href="/docs"
            aria-current={isDocsActive ? "page" : undefined}
            className={`rounded-lg px-3.5 py-2 text-sm transition ${
              isDocsActive
                ? "font-semibold text-amber-600 hover:bg-yellow-50"
                : "font-medium text-slate-700 hover:bg-yellow-50 hover:text-slate-950"
            }`}
          >
            Docs
          </Link>

          {isAuthenticated ? (
            <div ref={menuContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label="Open profile menu"
                aria-expanded={menuOpen}
                className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-yellow-400 bg-yellow-100 text-slate-950 shadow-xs transition hover:bg-yellow-200 focus:outline-none focus:ring-2 focus:ring-yellow-300"
              >
                <User className="h-5 w-5" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-2 w-60 overflow-hidden rounded-2xl border border-yellow-200 bg-white p-1.5 shadow-xl">
                  <div className="border-b border-slate-100 px-3 py-2.5">
                    <p className="truncate text-sm font-bold text-slate-950">
                      {user?.name || "Signed in user"}
                    </p>
                    {user?.email && (
                      <p className="truncate text-xs text-slate-500">
                        {user.email}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onLogout?.();
                    }}
                    className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-rose-600 transition hover:bg-rose-50"
                  >
                    <LogOut className="h-4 w-4" />
                    Logout
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onLoginClick}
              className="rounded-xl bg-yellow-400 px-4 py-2 text-sm font-semibold text-slate-950 shadow-xs transition hover:bg-yellow-300"
            >
              Login
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
