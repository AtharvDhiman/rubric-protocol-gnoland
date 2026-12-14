import { verifierResources } from "@/lib/server/realm-context";
import * as z from "zod";
import { createGeminiAdapter } from "@/lib/ai/providers";
import { dailyLimit } from "@/lib/circuit";
import { readBoundedJson } from "@/lib/server/bounded-json";
import { scope } from "@/lib/server/chain";
import { mutationError, throttle } from "@/lib/server/request-policy";
import { currentWalletSession, sessionMutationError } from "@/lib/server/session";
import { consumeDailyQuota } from "@/lib/server/storage";

export const runtime = "nodejs";
const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });

const visionInputSchema = z.strictObject({
  consent: z.literal(true),
  mimeType: z.enum(["image/png", "image/jpeg"]),
  base64Data: z.string().min(16).max(1_400_000).regex(/^[A-Za-z0-9+/=]+$/),
  prompt: z.string().trim().min(4).max(400).default("Summarize visible UI, charts, or text evidence objectively."),
});

export async function POST(request: Request) {
  const denied = sessionMutationError(request) ?? mutationError(request);
  if (denied) return reply({ error: "Use a same-origin JSON request." }, denied);
  if (throttle(request, "vision-analysis", 4)) return reply({ error: "Vision analysis requests are rate limited." }, 429);

  const raw = await readBoundedJson(request, 1_500_000);
  if (!raw.ok) return reply({ error: "Image payload invalid or exceeds size limit." }, raw.status);
  const parsed = visionInputSchema.safeParse(raw.value);
  if (!parsed.success) return reply({ error: "Explicit consent and a valid PNG/JPEG image (<= 1 MB) are required." }, 400);

  try {
    const session = await currentWalletSession(request);
    if (!session) return reply({ error: "Sign in with Adena to use optional Gemini vision analysis." }, 401);

    const adapter = createGeminiAdapter();
    if (!adapter.isConfigured() || !adapter.analyzeImage) {
      return reply({ error: "Gemini vision is unavailable. Local browser OCR remains available." }, 503);
    }
    const quota = verifierResources(scope());
    const ok =
      (await consumeDailyQuota(quota + ":vision:" + session.wallet, 2)) &&
      (await consumeDailyQuota(quota, dailyLimit));
    if (!ok) {
      return reply({ error: "Free daily vision quota reached. Local browser OCR remains available." }, 429);
    }

    const bytes = Buffer.from(parsed.data.base64Data, "base64");
    if (bytes.length > 1_000_000) return reply({ error: "Decoded image exceeds 1 MB." }, 400);
    const isPng = bytes.subarray(0, 4).toString("hex") === "89504e47";
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
    if ((parsed.data.mimeType === "image/png" && !isPng) || (parsed.data.mimeType === "image/jpeg" && !isJpeg)) {
      return reply({ error: "Image header does not match declared MIME type." }, 400);
    }

    const vision = await adapter.analyzeImage({
      mimeType: parsed.data.mimeType,
      base64Data: parsed.data.base64Data,
      prompt: parsed.data.prompt,
    });
    return reply({ vision, advisory: true });
  } catch {
    return reply({ error: "Gemini vision analysis could not complete. Local browser OCR remains available." }, 503);
  }
}
