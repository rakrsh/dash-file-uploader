import React, { useEffect, useRef } from "react";
import PropTypes from "prop-types";
import Uppy from "@uppy/core";
import Dashboard from "@uppy/dashboard";
import "@uppy/core/css/style.css";
import "@uppy/dashboard/css/style.css";
import {
  acceptedEvent,
  completedEvent,
  failedEvent
} from "../utils/uploadProtocol";

function makeId(prefix) {
  return `${prefix}-${crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`}`;
}

function jsonHeaders(csrfHeaderName, csrfToken) {
  const headers = { "Content-Type": "application/json" };
  if (csrfHeaderName && csrfToken) {
    headers[csrfHeaderName] = csrfToken;
  }
  return headers;
}

function chunkHeaders(csrfHeaderName, csrfToken, offset, sha256) {
  const headers = { "Upload-Offset": String(offset) };
  if (sha256) {
    headers["X-Upload-SHA256"] = sha256;
  }
  if (csrfHeaderName && csrfToken) {
    headers[csrfHeaderName] = csrfToken;
  }
  return headers;
}

function recoveryKey(routePrefix) {
  return `dash-file-uploader:${routePrefix}:sessions`;
}

function readRecovery(routePrefix) {
  try {
    return JSON.parse(localStorage.getItem(recoveryKey(routePrefix)) || "{}");
  } catch {
    return {};
  }
}

function writeRecovery(routePrefix, fileId, value) {
  const recovery = readRecovery(routePrefix);
  if (value) {
    recovery[fileId] = value;
  } else {
    delete recovery[fileId];
  }
  localStorage.setItem(recoveryKey(routePrefix), JSON.stringify(recovery));
}

function openRecoveryDatabase() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error("IndexedDB is unavailable"));
      return;
    }
    const request = window.indexedDB.open("dash-file-uploader-recovery", 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("files")) {
        request.result.createObjectStore("files", { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function storeRecoveredFile(file) {
  try {
    const database = await openRecoveryDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction("files", "readwrite");
      transaction.objectStore("files").put({
        id: file.id,
        name: file.name,
        type: file.type,
        size: file.size,
        data: file.data
      });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  } catch {
    // IndexedDB is optional; server resume still requires a reselected file.
  }
}

async function loadRecoveredFiles(uppy, routePrefix) {
  try {
    const recovery = readRecovery(routePrefix);
    const entries = Object.entries(recovery);
    if (!entries.length) return;
    const database = await openRecoveryDatabase();
    for (const [fileId, saved] of entries) {
      const record = await new Promise((resolve, reject) => {
        const transaction = database.transaction("files", "readonly");
        const request = transaction.objectStore("files").get(fileId);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      if (!record) continue;
      if (!saved?.sessionId) {
        try {
          uppy.addFile({
            id: fileId,
            name: record.name,
            type: record.type,
            data: record.data,
            source: "restored"
          });
        } catch {
          // A restored file may already be present.
        }
        continue;
      }
      const statusResponse = await fetch(
        `${routePrefix}/sessions/${saved.sessionId}`,
        { credentials: "same-origin" }
      );
      if (!statusResponse.ok) continue;
      const status = await statusResponse.json();
      if (["cancelled", "expired", "completed"].includes(status.state)) {
        writeRecovery(routePrefix, fileId, null);
        continue;
      }
      try {
        uppy.addFile({
          id: fileId,
          name: record.name,
          type: record.type,
          data: record.data,
          source: "restored"
        });
      } catch {
        // A restored file may already be present.
      }
    }
    database.close();
  } catch {
    // Recovery is best-effort and must not block the component.
  }
}

async function sha256Hex(data) {
  if (!crypto.subtle) {
    return null;
  }
  const digest = await crypto.subtle.digest("SHA-256", await data.arrayBuffer());
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function errorDetails(response) {
  return response.json().catch(() => ({
    code: "TRANSFER_FAILED",
    message: "The upload request failed.",
    retryable: true
  }));
}

/** A secure, resumable file upload component backed by Dash server sessions. */
export default function FileUploader(props) {
  const {
    id,
    disabled,
    maxFileSize,
    maxFiles,
    acceptedFileTypes,
    routePrefix,
    csrfHeaderName,
    csrfToken,
    setProps
  } = props;
  const targetRef = useRef(null);
  const uppyRef = useRef(null);
  const activeSessionsRef = useRef(new Map());
  const eventHistoryRef = useRef([]);
  const completedHistoryRef = useRef([]);

  useEffect(() => {
    if (!targetRef.current) {
      return undefined;
    }

    const uppy = new Uppy({
      id,
      autoProceed: false,
      restrictions: {
        maxFileSize: maxFileSize || undefined,
        maxNumberOfFiles: maxFiles || undefined,
        allowedFileTypes: acceptedFileTypes && acceptedFileTypes.length
          ? acceptedFileTypes
          : undefined
      }
    });

    uppy.use(Dashboard, {
      target: targetRef.current,
      inline: true,
      disabled,
      proudlyDisplayPoweredByUppy: false,
      showProgressDetails: true,
      showLinkToFileUploadResult: false,
      hideUploadButton: false
    });

    uppy.on("file-added", (file) => {
      storeRecoveredFile(file);
      writeRecovery(routePrefix, file.id, { sessionId: null, fileId: file.id });
    });
    loadRecoveredFiles(uppy, routePrefix);
    uppy.on("upload", async (_uploadId, filesToUpload) => {
      const batchId = makeId("batch");
      const files = filesToUpload;
      const eventId = makeId("event");

      const acceptedEvents = files.map((file) =>
        acceptedEvent(`${eventId}-${file.id}`, batchId, file.id)
      );
      eventHistoryRef.current = [...eventHistoryRef.current, ...acceptedEvents];
      setProps({ uploadEvents: eventHistoryRef.current });

      try {
        const recovery = readRecovery(routePrefix);
        let created = null;
        for (const file of files) {
          const saved = recovery[file.id];
          if (!saved?.sessionId) continue;
          const statusResponse = await fetch(
            `${routePrefix}/sessions/${saved.sessionId}`,
            { credentials: "same-origin" }
          );
          if (!statusResponse.ok) continue;
          const status = await statusResponse.json();
          if (!["cancelled", "expired", "completed"].includes(status.state)) {
            created = {
              sessionId: status.sessionId,
              batchId: status.batchId,
              files: status.files
            };
            break;
          }
        }

        if (!created) {
          const createResponse = await fetch(`${routePrefix}/sessions`, {
            method: "POST",
            credentials: "same-origin",
            headers: jsonHeaders(csrfHeaderName, csrfToken),
            body: JSON.stringify({
              files: files.map((file) => ({
                filename: file.name,
                size: file.size,
                mediaType: file.type || null
              }))
            })
          });

          if (!createResponse.ok) {
            const details = await errorDetails(createResponse);
            const failedEvents = files.map((file) =>
              failedEvent(
                makeId("event"),
                batchId,
                file.id,
                details.code,
                details.message,
                details.retryable
              )
            );
            eventHistoryRef.current = [...eventHistoryRef.current, ...failedEvents];
            setProps({ uploadEvents: eventHistoryRef.current });
            return;
          }
          created = await createResponse.json();
        }
        activeSessionsRef.current.set(batchId, {
          sessionId: created.sessionId,
          batchId,
          fileIds: files.map((file) => file.id)
        });

        const completedFiles = [];
        const events = [];

        for (let index = 0; index < files.length; index += 1) {
          const file = files[index];
          const serverFile = created.files[index];
          writeRecovery(routePrefix, file.id, {
            sessionId: created.sessionId,
            fileId: serverFile.fileId
          });
          let offset = Number(serverFile.receivedSize || 0);

          while (offset < file.size) {
            const end = Math.min(offset + 64 * 1024 * 1024, file.size);
            const chunk = file.data.slice(offset, end);
            const sha256 = await sha256Hex(chunk);
            const chunkResponse = await fetch(
              `${routePrefix}/sessions/${created.sessionId}/files/${serverFile.fileId}/chunks`,
              {
                method: "POST",
                credentials: "same-origin",
                headers: chunkHeaders(csrfHeaderName, csrfToken, offset, sha256),
                body: chunk
              }
            );

            if (!chunkResponse.ok) {
              const details = await errorDetails(chunkResponse);
              events.push(
                failedEvent(
                  makeId("event"),
                  batchId,
                  file.id,
                  details.code,
                  details.message,
                  details.retryable
                )
              );
              uppy.setFileState(file.id, {
                error: details.message,
                progress: { ...file.progress, uploadComplete: false }
              });
              break;
            }

            const chunkResult = await chunkResponse.json();
            offset = chunkResult.receivedSize;
            uppy.emit("upload-progress", {
              file,
              bytesUploaded: offset,
              bytesTotal: file.size
            });
          }

          if (offset !== file.size) {
            continue;
          }

          const finalizeResponse = await fetch(
            `${routePrefix}/sessions/${created.sessionId}/files/${serverFile.fileId}/finalize`,
            {
              method: "POST",
              credentials: "same-origin",
              headers: jsonHeaders(csrfHeaderName, csrfToken)
            }
          );

          if (!finalizeResponse.ok) {
            const details = await errorDetails(finalizeResponse);
            events.push(
              failedEvent(
                makeId("event"),
                batchId,
                file.id,
                details.code,
                details.message,
                details.retryable
              )
            );
            continue;
          }

          const finalized = await finalizeResponse.json();
          completedFiles.push({
            uploadRef: finalized.uploadRef,
            batchId,
            filename: finalized.filename,
            size: finalized.size,
            mediaType: finalized.mediaType
          });
          writeRecovery(routePrefix, file.id, null);
          events.push(completedEvent(makeId("event"), batchId, file.id));
        }

        eventHistoryRef.current = [...eventHistoryRef.current, ...events];
        completedHistoryRef.current = [...completedHistoryRef.current, ...completedFiles];
        setProps({
          uploadEvents: eventHistoryRef.current,
          completedFiles: completedHistoryRef.current
        });
        activeSessionsRef.current.delete(batchId);
      } catch (error) {
        const failedEvents = files.map((file) =>
          failedEvent(
            makeId("event"),
            batchId,
            file.id,
            "TRANSFER_FAILED",
            error instanceof Error ? error.message : "The upload could not be completed.",
            true
          )
        );
        eventHistoryRef.current = [...eventHistoryRef.current, ...failedEvents];
        setProps({ uploadEvents: eventHistoryRef.current });
      }
    });

    uppy.on("cancel-all", async () => {
      const cancellations = [...activeSessionsRef.current.values()];
      activeSessionsRef.current.clear();
      await Promise.all(
        cancellations.map(({ sessionId, batchId, fileIds }) =>
          fetch(`${routePrefix}/sessions/${sessionId}/cancel`, {
            method: "POST",
            credentials: "same-origin",
            headers: jsonHeaders(csrfHeaderName, csrfToken)
          }).then(() => {
            const cancelledEvents = fileIds.map((fileId) => ({
              eventId: makeId("event"),
              batchId,
              fileId,
              status: "cancelled"
            }));
            eventHistoryRef.current = [...eventHistoryRef.current, ...cancelledEvents];
            setProps({ uploadEvents: eventHistoryRef.current });
          })
        )
      );
    });

    uppyRef.current = uppy;

    return () => {
      uppy.close({ reason: "component-unmount" });
      uppyRef.current = null;
    };
  }, [id, disabled, maxFileSize, maxFiles, acceptedFileTypes, routePrefix, csrfHeaderName, csrfToken]);

  return React.createElement("div", {
    id,
    ref: targetRef,
    "aria-label": "File uploader",
    "aria-disabled": disabled
  });
}

FileUploader.propTypes = {
  /** Unique Dash component identifier. */
  id: PropTypes.string.isRequired,
  /** Disable file selection and upload controls. */
  disabled: PropTypes.bool,
  /** Maximum file size shown in browser restrictions. The server remains authoritative. */
  maxFileSize: PropTypes.number,
  /** Maximum number of files shown in browser restrictions. */
  maxFiles: PropTypes.number,
  /** Browser accepted-file-type hints. */
  acceptedFileTypes: PropTypes.arrayOf(PropTypes.string),
  /** Base URL for the app-scoped upload API. */
  routePrefix: PropTypes.string,
  /** Optional host-app CSRF request header name. */
  csrfHeaderName: PropTypes.string,
  /** Optional host-app CSRF token value. */
  csrfToken: PropTypes.string,
  /** Cumulative per-file server-accepted lifecycle events. */
  uploadEvents: PropTypes.arrayOf(PropTypes.object),
  /** Cumulative server-confirmed completed-file references and safe metadata. */
  completedFiles: PropTypes.arrayOf(PropTypes.object),
  /** Internal Dash callback used to publish component prop changes. */
  setProps: PropTypes.func
};

FileUploader.defaultProps = {
  disabled: false,
  maxFileSize: 5 * 1024 * 1024 * 1024,
  maxFiles: 10,
  acceptedFileTypes: [],
  routePrefix: "/_dash_file_uploader",
  csrfHeaderName: "",
  csrfToken: "",
  uploadEvents: [],
  completedFiles: [],
  setProps: () => {}
};
