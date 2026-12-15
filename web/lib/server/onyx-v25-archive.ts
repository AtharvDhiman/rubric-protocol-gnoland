import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { panelArchive } from "../onyx-v25-panel";
import { supportsOnyxV24 } from "./realm-context";

// Publish the route and discovery link together, only once an actual
// settlement export is available on the existing Onyx deployment.
export async function readPanelArchive() {
  if (!supportsOnyxV24()) return null;
  try {
    const file = await readFile(join(process.cwd(), "public/proofs/onyx-v25-panel.json"), "utf8");
    return panelArchive(JSON.parse(file));
  } catch {
    return null;
  }
}
