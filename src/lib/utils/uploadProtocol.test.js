import { describe, expect, it } from "vitest";
import {
  acceptedEvent,
  chunkSizeFor,
  completedEvent,
  failedEvent
} from "./uploadProtocol";

describe("upload protocol helpers", () => {
  it("caps browser chunks at both the transport and server limits", () => {
    expect(chunkSizeFor(64 * 1024 * 1024)).toBe(64 * 1024 * 1024);
    expect(chunkSizeFor(1024)).toBe(1024);
  });

  it("rejects invalid request limits", () => {
    expect(() => chunkSizeFor(0)).toThrow(RangeError);
  });

  it("creates stable event shapes", () => {
    expect(acceptedEvent("e", "b", "f")).toEqual({
      eventId: "e",
      batchId: "b",
      fileId: "f",
      status: "accepted"
    });
    expect(completedEvent("e", "b", "f").status).toBe("completed");
    expect(failedEvent("e", "b", "f", "TRANSFER_FAILED", "Failed", true)).toMatchObject({
      status: "failed",
      code: "TRANSFER_FAILED",
      retryable: true
    });
  });
});
