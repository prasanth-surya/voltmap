"use client";

import { useState } from "react";
import { ShareIcon } from "@/app/_map/icons";

// ShareButton opens the phone's share sheet, or copies the link where
// there is none.
export function ShareButton({ title, path, className }: { title: string; path: string; className: string }) {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const url = new URL(path, window.location.origin).toString();
    if (navigator.share) {
      await navigator.share({ title, url }).catch(() => {});
      return;
    }
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button type="button" onClick={share} className={className}>
      <ShareIcon className="size-4" />
      <span aria-live="polite">{copied ? "Link copied" : "Share"}</span>
    </button>
  );
}
