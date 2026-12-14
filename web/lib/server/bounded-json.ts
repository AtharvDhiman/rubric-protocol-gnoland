type IncomingBody = Pick<Request, "headers" | "body">;

export async function readBoundedBytes(request: IncomingBody, maxBytes: number) {
  const declared = request.headers.get("content-length");
  if (declared && Number(declared) > maxBytes) return { ok: false, status: 413 } as const;
  const reader = request.body?.getReader();
  if (!reader) return { ok: false, status: 400 } as const;
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413 } as const;
      }
      chunks.push(value);
    }
    const value = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) {
      value.set(chunk, offset);
      offset += chunk.length;
    }
    return { ok: true, value } as const;
  } catch {
    return { ok: false, status: 400 } as const;
  } finally {
    reader.releaseLock();
  }
}

export async function readBoundedJson(request: IncomingBody, maxBytes: number) {
  const bytes = await readBoundedBytes(request, maxBytes);
  if (!bytes.ok) return bytes;
  try {
    return { ok: true, value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.value)) as unknown } as const;
  } catch {
    return { ok: false, status: 400 } as const;
  }
}
