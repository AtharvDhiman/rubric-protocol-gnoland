"use client";

import { createContext, useContext, type ReactNode } from "react";

// Only new work can move to another realm. Historical reads, signatures and
// pending evidence always use the prefix from the current route.
const CreateOnV25 = createContext(false);

export function BountyDestination({ v25, children }: { v25: boolean; children: ReactNode }) {
  return <CreateOnV25.Provider value={v25}>{children}</CreateOnV25.Provider>;
}

export function useCreationPrefix(prefix: string) {
  const v25 = useContext(CreateOnV25);
  return prefix === "/mainnet" || !v25 ? prefix : "/v25";
}
