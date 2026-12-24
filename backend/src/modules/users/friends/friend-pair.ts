export function friendPair(firstId: string, secondId: string) {
  // PostgreSQL UUID order and normalized hexadecimal string order agree.
  const a = firstId.toLowerCase();
  const b = secondId.toLowerCase();

  return a < b
    ? { userLowId: a, userHighId: b }
    : { userLowId: b, userHighId: a };
}
