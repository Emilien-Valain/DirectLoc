"use client";

import { useEffect } from "react";
import { installErrorBeacon } from "@/lib/client-error";

/** Error tracking navigateur (toutes surfaces) : voir lib/client-error. */
export default function ErrorBeacon() {
  useEffect(() => {
    const off = installErrorBeacon();
    document.documentElement.dataset.errorBeacon = "on"; // repère pour les tests E2E
    return off;
  }, []);
  return null;
}
