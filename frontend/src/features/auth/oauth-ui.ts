// Only the fixed GitHub authorization endpoint is a valid external redirect.
export function isGithubAuthorizationUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.origin === "https://github.com"
      && url.pathname === "/login/oauth/authorize"
      && !url.username && !url.password && !url.hash;
  } catch {
    return false;
  }
}

// Never render provider-supplied error descriptions or arbitrary query text.
export function oauthFeedback(value: string | null): string | null {
  switch (value) {
    case "cancelled": return "GitHub authorization was cancelled. You can try again.";
    case "failed": return "GitHub sign-in or connection failed. Try again, or sign in with your existing password to connect GitHub.";
    case "linked": return "GitHub is connected to your account.";
    default: return null;
  }
}
