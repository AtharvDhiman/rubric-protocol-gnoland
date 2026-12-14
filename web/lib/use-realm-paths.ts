"use client";

import { usePathname } from "next/navigation";
import { realmPaths } from "./realm-paths";

export function useRealmPaths() {
  return realmPaths(usePathname());
}
