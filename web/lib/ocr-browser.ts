import { artifactLimit } from "./artifact-data";

export const ocrMaxPixels = 16_000_000;
export const ocrMaxDimension = 4096;

export type OcrResult = {
  text: string;
  confidence: number;
  durationMs: number;
  width: number;
  height: number;
  memoryMb: number | null;
  limitations: string[];
};

export type OcrOptions = {
  onProgress?: (progressPct: number, status: string) => void;
  signal?: AbortSignal;
  lang?: string;
};

async function readImageDimensions(file: Blob): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<{ width: number; height: number }>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => reject(new Error("Could not decode image dimensions in browser."));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function runBrowserOcr(file: File, options: OcrOptions = {}): Promise<OcrResult> {
  if (typeof window === "undefined") {
    throw new Error("Browser OCR runs only in a browser environment.");
  }
  if (!file.size || file.size > artifactLimit) {
    throw new Error("Choose an image file between 1 byte and 1 MB.");
  }
  const ext = file.name.split(".").at(-1)?.toLowerCase() ?? "";
  if (!["png", "jpg", "jpeg"].includes(ext)) {
    throw new Error("Browser OCR supports PNG and JPEG images.");
  }
  if (options.signal?.aborted) throw new Error("OCR was cancelled.");

  const { width, height } = await readImageDimensions(file);
  if (!width || !height || width > ocrMaxDimension || height > ocrMaxDimension || width * height > ocrMaxPixels) {
    throw new Error(`Image dimensions (${width}x${height}) exceed the OCR safety bounds (${ocrMaxDimension}px / 16MP).`);
  }

  const started = performance.now();
  options.onProgress?.(5, "Loading Tesseract Web Worker…");
  const { createWorker } = await import("tesseract.js");
  if (options.signal?.aborted) throw new Error("OCR was cancelled.");

  const worker = await createWorker(options.lang ?? "eng", 1, {
    workerPath: "/ocr/worker.min.js",
    workerBlobURL: false,
    logger: (msg: { status?: string; progress?: number }) => {
      if (typeof msg.progress === "number") {
        options.onProgress?.(Math.min(99, Math.max(10, Math.round(msg.progress * 100))), msg.status || "Recognizing text…");
      }
    },
  });

  const abortHandler = () => {
    void worker.terminate().catch(() => undefined);
  };
  options.signal?.addEventListener("abort", abortHandler, { once: true });

  try {
    const result = await worker.recognize(file);
    if (options.signal?.aborted) throw new Error("OCR was cancelled.");
    options.onProgress?.(100, "Complete");
    const perfMemory = (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory?.usedJSHeapSize;
    return {
      text: result.data.text.trim(),
      confidence: Math.round(result.data.confidence),
      durationMs: Math.round(performance.now() - started),
      width,
      height,
      memoryMb: typeof perfMemory === "number" ? Number((perfMemory / (1024 * 1024)).toFixed(1)) : null,
      limitations: [
        "Local Tesseract.js Web Worker OCR extracts visible character glyphs without verifying screenshot authenticity.",
        "Accuracy depends on image resolution, contrast, and trained language coverage.",
      ],
    };
  } finally {
    options.signal?.removeEventListener("abort", abortHandler);
    await worker.terminate().catch(() => undefined);
  }
}
