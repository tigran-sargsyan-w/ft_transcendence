interface LegalLocation {
  pathname: string;
  search: string;
  state?: unknown;
}

export function shouldReturnToTwoFactor(
  location: LegalLocation,
): boolean {
  if (location.pathname === "/") {
    return new URLSearchParams(location.search)
      .get("twoFactor") === "required";
  }

  if (
    location.pathname !== "/privacy" &&
    location.pathname !== "/terms"
  ) {
    return false;
  }

  const state = location.state;

  return (
    typeof state === "object" &&
    state !== null &&
    "returnToTwoFactor" in state &&
    state.returnToTwoFactor === true
  );
}
