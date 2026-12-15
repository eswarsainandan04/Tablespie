"use client";

import { useSyncExternalStore } from "react";
import { Loader2 } from "lucide-react";

import ApiManagement from "@/components/apimanagement";

const subscribeNever = () => () => {};

export default function ApiKeysPage() {
  const isInBrowser = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false
  );

  if (!isInBrowser) {
    return (
      <div className="bg-plus-grid flex min-h-screen flex-col items-center justify-center px-4 text-center">
        <div className="flex flex-col items-center rounded-3xl border border-yellow-200 bg-white/95 px-10 py-9 shadow-xl backdrop-blur-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/Logo.png"
            alt="TablesPie"
            className="h-14 w-auto object-contain"
          />
          <div className="mt-6 flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-yellow-500" />
            <span className="text-sm font-semibold text-slate-800">
              Loading...
            </span>
          </div>
        </div>
      </div>
    );
  }

  return <ApiManagement />;
}
