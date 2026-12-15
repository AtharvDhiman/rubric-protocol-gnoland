import { supportsOnyxV24 } from "@/lib/server/realm-context";
import { GuidedDemo } from "./GuidedDemo";

export default function Demo() {
  return <GuidedDemo v24={supportsOnyxV24()} />;
}
