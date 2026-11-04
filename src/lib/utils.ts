// Turns an RTK Query `.unwrap()` rejection (`{ status, data }`) into a message.
export function getErrorMessage(error: unknown): string {
  const { status, data, originalStatus } = (error ?? {}) as {
    status?: unknown;
    data?: unknown;
    originalStatus?: unknown;
  };

  if (status === 'FETCH_ERROR') return 'Could not reach the server.';
  // fetchBaseQuery reports a body that isn't JSON (such as Django's HTML error
  // page for a 500) with the raw text as `data`. That must never be shown as
  // is. The stream client's PARSING_ERROR has an object as `data` and falls
  // through to the `detail` branch below.
  if (status === 'PARSING_ERROR' && typeof data === 'string') {
    return typeof originalStatus === 'number'
      ? `The server responded with ${originalStatus}.`
      : 'Received an unexpected response from the server.';
  }
  if (typeof data === 'string' && data) return data;

  if (data && typeof data === 'object') {
    const body = data as Record<string, unknown>;
    if (typeof body.detail === 'string') return body.detail;
    if (typeof body.error === 'string') return body.error;

    // DRF field errors: { pdf: ["msg"] }
    const fieldErrors = Object.entries(body).flatMap(([field, messages]) =>
      Array.isArray(messages)
        ? messages.map(message => `${field}: ${String(message)}`)
        : [],
    );
    if (fieldErrors.length > 0) return fieldErrors.join(' ');

    return JSON.stringify(data);
  }

  return 'Something went wrong.';
}
