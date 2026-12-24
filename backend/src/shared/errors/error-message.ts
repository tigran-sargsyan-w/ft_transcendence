// `fetch failed` says nothing: the reason (ECONNREFUSED, ENOTFOUND...) is in
// its `cause`, as a code, or only as a message.
export function errorMessage(error: unknown) {
  if (!(error instanceof Error)) {
    return String(error);
  }

  const { cause } = error;
  const reason =
    cause instanceof Error
      ? ((cause as { code?: string }).code ?? cause.message)
      : '';

  return reason ? `${error.message} (${reason})` : error.message;
}
