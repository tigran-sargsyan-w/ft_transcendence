export class ApiError extends Error {
  readonly code: string; // 'EMAIL_ALREADY_EXISTS', 'AUTH_INVALID_CREDENTIALS', ...
  readonly status: number;
  // Optional extra data from the backend; its shape depends on `code`
  // (e.g. { field: [messages] } for VALIDATION_ERROR, the current incident
  // for INCIDENT_VERSION_CONFLICT).
  readonly details: unknown;

  constructor(code: string, message: string, status: number, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

// <T> = "le type de data, que l'appelant précise"
export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body instanceof FormData) {
    // Let the browser generate the multipart boundary.
    headers.delete("Content-Type");
  } else if (typeof options.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      ...options,
      credentials: "include",
      headers,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError("NETWORK_ERROR", "Cannot reach the backend", 0);
  }

  if (response.status === 204) return undefined as T; // logout : pas de corps

  const body = await response.json().catch((error: unknown) => {
    if (options.signal?.aborted) throw error;
    return null;
  });

  if (!response.ok) {
    throw new ApiError(
      body?.error?.code ?? "UNKNOWN",
      body?.error?.message ?? `Request failed (${response.status})`,
      response.status,
      body?.error?.details,
    );
  }
  if (!body || typeof body !== "object" || !("data" in body)) {
    throw new ApiError(
      "INVALID_RESPONSE",
      "Invalid backend response",
      response.status,
    );
  }
  return body.data as T;
}
