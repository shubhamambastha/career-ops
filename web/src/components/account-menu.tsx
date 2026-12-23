"use client";

import { useEffect } from "react";
import { LogOut, Users } from "lucide-react";
import { useT } from "@/components/i18n-provider";
import { PROFILE_KEY } from "@/lib/profile-storage.mjs";

const ACTION =
  "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-muted hover:bg-surface-hover hover:text-foreground md:min-h-0 md:min-w-0 md:p-2";

/** Who is signed in, with switch and log out. Only rendered behind gateway.mjs. */
export function AccountMenu({ user }: { user: string }) {
  const t = useT();
  // Another tab switched profile: this one still shows the old user's data while
  // its requests now reach the new user's files, so reload it.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === PROFILE_KEY && e.newValue && e.newValue !== user) window.location.reload();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [user]);

  // Plain anchors: the gateway serves these paths, and a <Link> would prefetch /logout.
  return (
    <div className="flex items-center gap-2 px-1">
      <span aria-hidden className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold uppercase text-brand-text">
        {user[0]}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm" title={t("Signed in as {name}", { name: user })}>{user}</span>
      <a href="/login" aria-label={t("Switch profile")} title={t("Switch profile")} className={ACTION}>
        <Users className="size-4" />
      </a>
      <a href="/logout" aria-label={t("Log out")} title={t("Log out")} className={ACTION}>
        <LogOut className="size-4" />
      </a>
    </div>
  );
}
