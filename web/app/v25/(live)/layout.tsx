import { notFound } from "next/navigation";
import { supportsOnyxV25 } from "@/lib/server/realm-context";

export const dynamic = "force-dynamic";

export default function V25Layout({ children }: { children: React.ReactNode }) {
  if (!supportsOnyxV25()) notFound();
  return children;
}
