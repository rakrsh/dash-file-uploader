export function chunkSizeFor(maxRequestSizeBytes) {
  if (!Number.isInteger(maxRequestSizeBytes) || maxRequestSizeBytes <= 0) {
    throw new RangeError("maxRequestSizeBytes must be a positive integer");
  }
  return Math.min(64 * 1024 * 1024, maxRequestSizeBytes);
}

export function failedEvent(eventId, batchId, fileId, code, message, retryable = true) {
  return {
    eventId,
    batchId,
    fileId,
    status: "failed",
    code,
    message,
    retryable
  };
}

export function acceptedEvent(eventId, batchId, fileId) {
  return {
    eventId,
    batchId,
    fileId,
    status: "accepted"
  };
}

export function completedEvent(eventId, batchId, fileId) {
  return {
    eventId,
    batchId,
    fileId,
    status: "completed"
  };
}
