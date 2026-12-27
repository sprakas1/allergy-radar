/** Constant-time UTF-8 compare so token checks do not leak matching prefixes. */
export function timingSafeEqualUtf8(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  const len = Math.max(a.byteLength, b.byteLength, 1);
  let diff = a.byteLength ^ b.byteLength;
  for (let i = 0; i < len; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export function bearerTokenFromHeader(header: string | null | undefined): string | null {
  if (!header) return null;
  const match = /^\s*Bearer\s+(\S+)\s*$/i.exec(header);
  return match?.[1] ?? null;
}

/**
 * Accept only when DIGEST_API_TOKEN is set and matches the Bearer token.
 * Unset / empty expected tokens fail closed (never authorize).
 */
export function digestTokenAccepted(
  expected: string | undefined,
  authorizationHeader: string | null | undefined,
): boolean {
  if (!expected) return false;
  const provided = bearerTokenFromHeader(authorizationHeader);
  if (!provided) return false;
  return timingSafeEqualUtf8(provided, expected);
}
