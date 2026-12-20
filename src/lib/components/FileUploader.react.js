import React, { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import Uppy from "@uppy/core";
import Dashboard from "@uppy/dashboard";
import "@uppy/core/css/style.css";
import "@uppy/dashboard/css/style.css";
import "./FileUploader.css";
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

function uploadChunk(url, chunk, headers, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    Object.entries(headers).forEach(([name, value]) => {
      xhr.setRequestHeader(name, value);
    });
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) {
        onProgress(event.loaded);
      }
    });
    xhr.addEventListener("load", () => {
      resolve({
        ok: xhr.status >= 200 && xhr.status < 300,
        json: async () => JSON.parse(xhr.responseText)
      });
    });
    xhr.addEventListener("error", () => reject(new Error("The upload request failed.")));
    xhr.addEventListener("abort", () => reject(new Error("The upload request was cancelled.")));
    xhr.send(chunk);
  });
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let value = bytes;
  let unitIndex = -1;
  do {
    value /= 1024;
    unitIndex += 1;
  } while (value >= 1024 && unitIndex < units.length - 1);
  return `${value.toFixed(1)} ${units[unitIndex]}`;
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
    className,
    style,
    setProps
  } = props;
  const targetRef = useRef(null);
  const uppyRef = useRef(null);
  const [uploadProgress, setUploadProgress] = useState(null);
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
      const totalBytes = files.reduce((total, file) => total + file.size, 0);
      const progressByFile = new Map(files.map((file) => [file.id, 0]));
      let activeFilename = files[0]?.name || "";
      const updateProgress = (phase, file, fileBytes) => {
        if (file) {
          activeFilename = file.name;
          if (typeof fileBytes === "number") {
            progressByFile.set(file.id, Math.min(file.size, fileBytes));
          }
        }
        const loaded = [...progressByFile.values()].reduce((total, size) => total + size, 0);
        setUploadProgress({ activeFilename, loaded, phase, totalBytes });
      };
      updateProgress("uploading", files[0], 0);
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
            updateProgress("failed");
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
          updateProgress("preparing", file, offset);

          while (offset < file.size) {
            const end = Math.min(offset + 64 * 1024 * 1024, file.size);
            const chunk = file.data.slice(offset, end);
            const sha256 = await sha256Hex(chunk);
            const chunkResponse = await uploadChunk(
              `${routePrefix}/sessions/${created.sessionId}/files/${serverFile.fileId}/chunks`,
              chunk,
              chunkHeaders(csrfHeaderName, csrfToken, offset, sha256),
              (chunkLoaded) => {
                const loaded = Math.min(file.size, offset + chunkLoaded);
                updateProgress("uploading", file, loaded);
                uppy.emit("upload-progress", {
                  file,
                  bytesUploaded: loaded,
                  bytesTotal: file.size
                });
              }
            );

            if (!chunkResponse.ok) {
              const details = await errorDetails(chunkResponse);
              updateProgress("failed", file, offset);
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
            updateProgress("uploading", file, offset);
          }

          if (offset !== file.size) {
            continue;
          }

          updateProgress("finalizing", file, offset);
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
            updateProgress("failed", file, offset);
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
          updateProgress("uploading", file, file.size);
          writeRecovery(routePrefix, file.id, null);
          events.push(completedEvent(makeId("event"), batchId, file.id));
        }

        updateProgress(events.some((event) => event.status === "failed") ? "failed" : "completed");
        eventHistoryRef.current = [...eventHistoryRef.current, ...events];
        completedHistoryRef.current = [...completedHistoryRef.current, ...completedFiles];
        setProps({
          uploadEvents: eventHistoryRef.current,
          completedFiles: completedHistoryRef.current
        });
        activeSessionsRef.current.delete(batchId);
      } catch (error) {
        updateProgress("failed");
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

  let progressElement = null;
  if (uploadProgress) {
    const total = Math.max(uploadProgress.totalBytes, 1);
    const complete = uploadProgress.phase === "completed";
    const max = complete ? total : total + 1;
    const value = complete
      ? total
      : Math.min(uploadProgress.loaded, Math.max(total - 1, 0));
    const percent = complete
      ? 100
      : Math.min(99, Math.floor((uploadProgress.loaded / total) * 100));
    const status = {
      uploading: `Uploading ${uploadProgress.activeFilename}`,
      preparing: `Preparing ${uploadProgress.activeFilename}`,
      finalizing: `Finalizing ${uploadProgress.activeFilename}`,
      completed: "Upload complete",
      failed: "Upload failed",
      cancelled: "Upload cancelled"
    }[uploadProgress.phase];
    progressElement = React.createElement(
      "div",
      { className: "dash-file-uploader__progress" },
      React.createElement("progress", {
        "aria-label": "Upload progress",
        className: "dash-file-uploader__progress-bar",
        "data-testid": "upload-progress",
        max,
        value
      }),
      React.createElement(
        "div",
        { className: "dash-file-uploader__progress-details" },
        React.createElement(
          "span",
          {
            "aria-live": "polite",
            "data-testid": "upload-progress-status",
            role: "status"
          },
          status
        ),
        React.createElement(
          "span",
          null,
          `${percent}% - ${formatBytes(uploadProgress.loaded)} of ${formatBytes(uploadProgress.totalBytes)}`
        )
      )
    );
  }

  return React.createElement(
    "div",
    {
      className: ["dash-file-uploader", className].filter(Boolean).join(" "),
      id,
      style
    },
    React.createElement("div", {
      ref: targetRef,
      "aria-label": "File uploader",
      "aria-disabled": disabled
    }),
    progressElement
  );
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
  /** Optional browser filter; omit or pass [] to allow any file type. This does not validate server-side content. */
  acceptedFileTypes: PropTypes.arrayOf(PropTypes.string),
  /** Base URL for the app-scoped upload API. */
  routePrefix: PropTypes.string,
  /** Optional host-app CSRF request header name. */
  csrfHeaderName: PropTypes.string,
  /** Optional host-app CSRF token value. */
  csrfToken: PropTypes.string,
  /** CSS class applied to the uploader root for host-framework integration. */
  className: PropTypes.string,
  /** Inline styles applied to the uploader root, including CSS custom properties. */
  style: PropTypes.object,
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
