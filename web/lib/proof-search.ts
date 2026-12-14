import { addressPattern, idPattern, transactionHash } from "./circuit";

export function proofSearchValue(input: unknown) {
  if (typeof input !== "string") return "";
  const value = input.trim();
  if (value.length > 120) return "";
  return idPattern.test(value.toLowerCase()) ? value.toLowerCase() : value;
}

export function proofSearchParams(query: string, cursor: string) {
  const title = query && !idPattern.test(query) && !addressPattern.test(query) && !transactionHash(query);
  return new URLSearchParams(title ? { title: query, cursor } : { q: query, cursor });
}
