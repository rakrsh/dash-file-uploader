import React, { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import Uppy from "@uppy/core";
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

function uploadChunk(url, chunk, headers, onProgress, signal) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const onAbort = () => xhr.abort();
    const cleanup = () => signal?.removeEventListener("abort", onAbort);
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
      cleanup();
      resolve({
        ok: xhr.status >= 200 && xhr.status < 300,
        json: async () => JSON.parse(xhr.responseText)
      });
    });
    xhr.addEventListener("error", () => {
      cleanup();
      reject(new Error("The upload request failed."));
    });
    xhr.addEventListener("abort", () => {
      cleanup();
      reject(new Error("The upload request was cancelled."));
    });
    if (signal) {
      if (signal.aborted) {
        reject(new Error("The upload request was cancelled."));
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }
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

function formatTimeRemaining(seconds) {
  if (seconds < 60) return `${seconds}s left`;
  return `${Math.ceil(seconds / 60)}m left`;
}

function icon(name) {
  const paths = {
    upload: "M12 16V4m0 0L7 9m5-5 5 5M5 15v4h14v-4",
    file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm0 0v6h6M8 13h8m-8 4h8",
    image: "M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M9 9h.01",
    archive: "M4 4h16v16H4zM4 8h16M9 4v4m3 3h.01",
    check: "m5 12 4 4L19 6",
    alert: "M12 3 2.8 19h18.4L12 3zm0 6v4m0 3h.01",
    retry: "M20 7v5h-5M4 17v-5h5m-4.2-3A8 8 0 0 1 18 7l2 5M4 12l2 5a8 8 0 0 0 13.2 2",
    close: "M6 6l12 12M18 6 6 18",
    trash: "M3 6h18m-2 0-1 14H6L5 6m4 0V4h6v2m-5 4v7m4-7v7"
  };
  return React.createElement(
    "svg",
    {
      "aria-hidden": "true",
      className: "dash-file-uploader__icon",
      fill: "none",
      focusable: "false",
      stroke: "currentColor",
      strokeLinecap: "round",
      strokeLinejoin: "round",
      strokeWidth: "1.8",
      viewBox: "0 0 24 24"
    },
    React.createElement("path", { d: paths[name] || paths.file })
  );
}

function fileIcon(file) {
  const type = (file.type || "").toLocaleLowerCase();
  const extension = file.name.split(".").pop().toLocaleLowerCase();
  if (type.startsWith("image/")) return "image";
  if (["zip", "gz", "tar", "7z", "rar"].includes(extension)) return "archive";
  return "file";
}

function acceptsFileType(file, acceptedTypes) {
  if (!acceptedTypes?.length) return true;
  const filename = file.name.toLocaleLowerCase();
  const mimeType = (file.type || "").toLocaleLowerCase();
  return acceptedTypes.some((acceptedType) => {
    const type = acceptedType.toLocaleLowerCase();
    if (type.startsWith(".")) return filename.endsWith(type);
    if (type.endsWith("/*")) return mimeType.startsWith(type.slice(0, -1));
    return mimeType === type;
  });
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
  const inputRef = useRef(null);
  const uppyRef = useRef(null);
  const [queueRows, setQueueRows] = useState([]);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const activeSessionsRef = useRef(new Map());
  const eventHistoryRef = useRef([]);
  const completedHistoryRef = useRef([]);

  useEffect(() => {
    const uppy = new Uppy({
      id,
      autoProceed: false,
      onBeforeFileAdded: (file, currentFiles) => {
        const duplicate = Object.values(currentFiles).some(
          (existing) =>
            existing.name.toLocaleLowerCase() === file.name.toLocaleLowerCase() &&
            existing.size === file.size &&
            existing.data?.lastModified === file.data?.lastModified
        );
        let kind = null;
        let message = "";
        if (duplicate) {
          kind = "duplicate";
          message = "A matching file is already in the queue.";
        } else if (maxFileSize && file.size > maxFileSize) {
          kind = "size";
          message = `File exceeds the ${formatBytes(maxFileSize)} limit.`;
        } else if (!acceptsFileType(file, acceptedFileTypes)) {
          kind = "type";
          message = `This file type is not accepted. Allowed: ${acceptedFileTypes.join(", ")}.`;
        } else if (maxFiles && Object.keys(currentFiles).length >= maxFiles) {
          kind = "limit";
          message = `Maximum of ${maxFiles} files reached. Remove a file to make room.`;
        }
        if (kind) {
          setQueueRows((rows) => [
            ...rows,
            {
              id: makeId("rejected"),
              name: file.name,
              type: file.type,
              size: file.size,
              status: kind,
              message
            }
          ]);
          return false;
        }
        return true;
      },
      restrictions: {
        maxFileSize: maxFileSize || undefined,
        maxNumberOfFiles: maxFiles || undefined,
        allowedFileTypes: acceptedFileTypes && acceptedFileTypes.length
          ? acceptedFileTypes
          : undefined
      }
    });

    uppy.on("file-added", (file) => {
      storeRecoveredFile(file);
      if (file.source !== "restored") {
        writeRecovery(routePrefix, file.id, { sessionId: null, fileId: file.id });
      }
      setQueueRows((rows) => [
        ...rows,
        {
          id: file.id,
          fileId: file.id,
          name: file.name,
          type: file.type,
          size: file.size,
          status: "queued",
          loaded: Number(file.progress?.bytesUploaded || 0),
          message: ""
        }
      ]);
    });
    uppy.on("file-removed", (file) => {
      writeRecovery(routePrefix, file.id, null);
      setQueueRows((rows) => rows.filter((row) => row.id !== file.id));
    });
    loadRecoveredFiles(uppy, routePrefix);
    uppy.on("upload", async (_uploadId, filesToUpload) => {
      const savedSessions = new Map();
      const recoveryAtStart = readRecovery(routePrefix);
      filesToUpload.forEach((file) => {
        const sessionId = recoveryAtStart[file.id]?.sessionId || "";
        if (!savedSessions.has(sessionId)) savedSessions.set(sessionId, []);
        savedSessions.get(sessionId).push(file);
      });
      if (savedSessions.size > 1) {
        savedSessions.forEach((files) => {
          uppy.emit("upload", makeId("upload"), files);
        });
        return;
      }
      const batchId = makeId("batch");
      const files = filesToUpload;
      const totalBytes = files.reduce((total, file) => total + file.size, 0);
      const progressByFile = new Map(files.map((file) => [file.id, 0]));
      let activeFilename = files[0]?.name || "";
      setQueueRows((rows) =>
        rows.map((row) =>
          files.some((file) => file.id === row.fileId)
            ? { ...row, batchId }
            : row
        )
      );
      const updateProgress = (phase, file, fileBytes) => {
        if (file) {
          const progressNow = Date.now();
          activeFilename = file.name;
          const loadedBytes =
            typeof fileBytes === "number"
              ? Math.min(file.size, fileBytes)
              : undefined;
          if (typeof fileBytes === "number") {
            progressByFile.set(file.id, loadedBytes);
          }
          const rowStatus = {
            preparing: "preparing",
            uploading: "uploading",
            finalizing: "finalizing",
            failed: "failed",
            completed: "completed",
            cancelled: "cancelled"
          }[phase];
          setQueueRows((rows) =>
            rows.map((row) =>
              row.fileId === file.id
                ? {
                    ...row,
                    batchId,
                    status: rowStatus || row.status,
                    loaded: loadedBytes === undefined ? row.loaded : loadedBytes,
                    startedAt: row.startedAt || progressNow,
                    etaSeconds:
                      phase === "uploading" && loadedBytes > 0 && loadedBytes < file.size
                        ? Math.ceil(
                            ((file.size - loadedBytes) / loadedBytes) *
                              Math.max(
                                (progressNow - (row.startedAt || progressNow)) / 1000,
                                0.1
                              )
                          )
                        : null
                  }
                : row
            )
          );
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
      const activeSession = {
        sessionId: null,
        batchId,
        fileIds: files.map((file) => file.id),
        currentFileId: null,
        controller: new AbortController()
      };
      activeSessionsRef.current.set(batchId, activeSession);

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
            files.forEach((file) => {
              setQueueRows((rows) =>
                rows.map((row) =>
                  row.fileId === file.id
                    ? { ...row, status: "failed", message: details.message, retryable: details.retryable }
                    : row
                )
              );
              uppy.setFileState(file.id, { error: details.message });
            });
            activeSessionsRef.current.delete(batchId);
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
        activeSession.sessionId = created.sessionId;
        setQueueRows((rows) =>
          rows.map((row) =>
            activeSession.fileIds.includes(row.fileId)
              ? { ...row, batchId, sessionReady: true }
              : row
          )
        );

        const completedFiles = [];
        const events = [];

        for (let index = 0; index < files.length; index += 1) {
          const file = files[index];
          activeSession.currentFileId = file.id;
          const savedFileId = recovery[file.id]?.fileId;
          const serverFile =
            created.files.find((candidate) => candidate.fileId === savedFileId) ||
            created.files.find((candidate) => candidate.filename === file.name) ||
            created.files[index];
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
              },
              activeSession.controller.signal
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
              setQueueRows((rows) =>
                rows.map((row) =>
                  row.fileId === file.id
                    ? {
                        ...row,
                        status: "failed",
                        message: details.message,
                        retryable: details.retryable
                      }
                    : row
                )
              );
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
              headers: jsonHeaders(csrfHeaderName, csrfToken),
              signal: activeSession.controller.signal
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
            uppy.setFileState(file.id, { error: details.message });
            setQueueRows((rows) =>
              rows.map((row) =>
                row.fileId === file.id
                  ? {
                      ...row,
                      status: "failed",
                      message: details.message,
                      retryable: details.retryable
                    }
                  : row
              )
            );
            continue;
          }

          const finalized = await finalizeResponse.json();
          uppy.emit("upload-success", file, {
            uploadURL: undefined,
            body: finalized
          });
          completedFiles.push({
            uploadRef: finalized.uploadRef,
            batchId,
            filename: finalized.filename,
            size: finalized.size,
            mediaType: finalized.mediaType
          });
          updateProgress("completed", file, file.size);
          writeRecovery(routePrefix, file.id, null);
          events.push(completedEvent(makeId("event"), batchId, file.id));
          activeSession.fileIds = activeSession.fileIds.filter((fileId) => fileId !== file.id);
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
        const cancelled = activeSession.controller.signal.aborted;
        updateProgress(cancelled ? "cancelled" : "failed");
        files.forEach((file) => {
          if (!activeSession.fileIds.includes(file.id)) return;
          if (!cancelled && activeSession.currentFileId !== file.id) {
            setQueueRows((rows) =>
              rows.map((row) =>
                row.fileId === file.id ? { ...row, status: "queued", batchId: undefined } : row
              )
            );
            return;
          }
          const message = cancelled
            ? "Upload cancelled. Retry to resume this file."
            : error instanceof Error
              ? error.message
              : "The upload could not be completed.";
          setQueueRows((rows) =>
            rows.map((row) =>
              row.fileId === file.id
                ? {
                    ...row,
                    status: cancelled ? "cancelled" : "failed",
                    message,
                    retryable: true
                  }
                : row
            )
          );
          uppy.setFileState(file.id, { error: message });
        });
        const failedEvents = files.map((file) =>
          activeSession.fileIds.includes(file.id) &&
          (cancelled || file.id === activeSession.currentFileId)
            ? failedEvent(
                makeId("event"),
                batchId,
                file.id,
                cancelled ? "UPLOAD_CANCELLED" : "TRANSFER_FAILED",
                cancelled
                  ? "The upload was cancelled."
                  : error instanceof Error
                    ? error.message
                    : "The upload could not be completed.",
                true
              )
            : null
        ).filter(Boolean);
        eventHistoryRef.current = [
          ...eventHistoryRef.current,
          ...(cancelled
            ? files.filter((file) => activeSession.fileIds.includes(file.id)).map((file) => ({
                eventId: makeId("event"),
                batchId,
                fileId: file.id,
                status: "cancelled"
              }))
            : failedEvents)
        ];
        setProps({ uploadEvents: eventHistoryRef.current });
        activeSessionsRef.current.delete(batchId);
      }
    });

    uppy.on("cancel-all", async () => {
      const cancellations = [...activeSessionsRef.current.values()];
      await Promise.all(
        cancellations.map(({ sessionId, fileIds, controller }) => {
          if (controller.signal.aborted) return Promise.resolve();
          controller.abort();
          if (!sessionId) return Promise.resolve();
          return fetch(`${routePrefix}/sessions/${sessionId}/cancel`, {
            method: "POST",
            credentials: "same-origin",
            headers: jsonHeaders(csrfHeaderName, csrfToken)
          }).then((response) => {
            if (!response.ok) {
              setQueueRows((rows) =>
                rows.map((row) =>
                  fileIds.includes(row.fileId)
                    ? { ...row, message: "Could not cancel the upload batch." }
                    : row
                )
              );
              return;
            }
          }).catch(() => {
            setQueueRows((rows) =>
              rows.map((row) =>
                fileIds.includes(row.fileId)
                  ? { ...row, message: "Could not cancel the upload batch." }
                  : row
              )
            );
          });
        })
      );
    });

    uppyRef.current = uppy;

    return () => {
      uppy.close({ reason: "component-unmount" });
      uppyRef.current = null;
    };
  }, [id, disabled, maxFileSize, maxFiles, acceptedFileTypes, routePrefix, csrfHeaderName, csrfToken]);

  const fileCount = queueRows.filter((row) => row.fileId).length;
  const atCapacity = Boolean(maxFiles && fileCount >= maxFiles);
  const activeCount = queueRows.filter((row) =>
    ["uploading", "preparing", "finalizing"].includes(row.status)
  ).length;
  const queuedCount = queueRows.filter(
    (row) => row.fileId && row.status === "queued" && !row.batchId
  ).length;
  const completedCount = queueRows.filter((row) => row.status === "completed").length;
  const addFiles = (selectedFiles) => {
    const uppy = uppyRef.current;
    if (!uppy || disabled || atCapacity) return;
    const files = Array.from(selectedFiles).map((file) => ({
      name: file.name,
      type: file.type,
      data: file,
      source: "local"
    }));
    if (files.length) uppy.addFiles(files);
  };
  const startUpload = () => {
    const uppy = uppyRef.current;
    if (!uppy || disabled || activeCount) return;
    uppy.upload().catch((error) => {
      const message =
        error instanceof Error ? error.message : "The upload could not be started.";
      setQueueRows((rows) =>
        rows.map((row) =>
          row.fileId && row.status === "queued"
            ? { ...row, status: "failed", message, retryable: true }
            : row
        )
      );
    });
  };
  const removeQueueRow = (row) => {
    const uppy = uppyRef.current;
    if (row.fileId && uppy?.getFile(row.fileId)) {
      uppy.removeFile(row.fileId);
      return;
    }
    setQueueRows((rows) => rows.filter((item) => item.id !== row.id));
  };
  const retryQueueRow = (row) => {
    const uppy = uppyRef.current;
    if (!row.fileId || !uppy?.getFile(row.fileId)) return;
    setQueueRows((rows) =>
      rows.map((item) =>
        item.id === row.id
          ? {
              ...item,
              batchId: undefined,
              status: "preparing",
              message: "",
              retryable: false,
              sessionReady: false,
              startedAt: null,
              etaSeconds: null
            }
          : item
      )
    );
    uppy.retryUpload(row.fileId);
  };
  const clearCompleted = () => {
    queueRows
      .filter((row) => row.status === "completed")
      .forEach((row) => removeQueueRow(row));
  };
  const openFilePicker = () => inputRef.current?.click();
  const acceptedHint = acceptedFileTypes.length
    ? acceptedFileTypes.join(", ")
    : "Any file type";
  const dropzone = React.createElement(
    "div",
    { className: "dash-file-uploader__dropzone-wrap" },
    React.createElement("input", {
      ref: inputRef,
      accept: acceptedFileTypes.length ? acceptedFileTypes.join(",") : undefined,
      "aria-hidden": "true",
      className: "dash-file-uploader__input",
      disabled: Boolean(disabled || atCapacity),
      multiple: true,
      onChange: (event) => {
        addFiles(event.currentTarget.files);
        event.currentTarget.value = "";
      },
      tabIndex: -1,
      type: "file"
    }),
    React.createElement(
      "button",
      {
        type: "button",
        className: [
          "dash-file-uploader__dropzone",
          isDragging ? "dash-file-uploader__dropzone--active" : ""
        ].filter(Boolean).join(" "),
        disabled: Boolean(disabled || atCapacity),
        "aria-describedby": `${id}-dropzone-help`,
        onClick: openFilePicker,
        onDragEnter: (event) => {
          event.preventDefault();
          if (!disabled && !atCapacity) setIsDragging(true);
        },
        onDragOver: (event) => {
          event.preventDefault();
          if (!disabled && !atCapacity) setIsDragging(true);
        },
        onDragLeave: (event) => {
          event.preventDefault();
          if (!event.currentTarget.contains(event.relatedTarget)) setIsDragging(false);
        },
        onDrop: (event) => {
          event.preventDefault();
          setIsDragging(false);
          addFiles(event.dataTransfer.files);
        }
      },
      React.createElement("span", { className: "dash-file-uploader__upload-icon" }, icon("upload")),
      React.createElement(
        "span",
        { className: "dash-file-uploader__dropzone-title" },
        atCapacity ? "File limit reached" : "Drag and drop files here"
      ),
      React.createElement(
        "span",
        { className: "dash-file-uploader__dropzone-description" },
        atCapacity ? "Remove a file from the queue to add another." : "or click to browse from your computer"
      ),
      React.createElement(
        "span",
        {
          className: "dash-file-uploader__policy",
          id: `${id}-dropzone-help`
        },
        React.createElement(
          "span",
          { className: "dash-file-uploader__policy-item" },
          React.createElement("span", { className: "dash-file-uploader__policy-label" }, "Types"),
          React.createElement("span", null, acceptedHint)
        ),
        maxFileSize
          ? React.createElement(
              "span",
              { className: "dash-file-uploader__policy-item" },
              React.createElement("span", { className: "dash-file-uploader__policy-label" }, "Max size"),
              React.createElement("span", null, formatBytes(maxFileSize))
            )
          : null,
        maxFiles
          ? React.createElement(
              "span",
              { className: "dash-file-uploader__policy-item" },
              React.createElement("span", { className: "dash-file-uploader__policy-label" }, "Files"),
              React.createElement("span", null, `Up to ${maxFiles}`)
            )
          : null
      )
    )
  );
  const queueElement = queueRows.length
    ? React.createElement(
        "section",
        {
          className: "dash-file-uploader__queue",
          "aria-labelledby": `${id}-queue-heading`,
          "aria-label": "Selected files"
        },
        React.createElement(
          "div",
          { className: "dash-file-uploader__queue-header" },
          React.createElement(
            "h3",
            { className: "dash-file-uploader__queue-title", id: `${id}-queue-heading` },
            `Queue (${queueRows.length})`
          ),
          completedCount
            ? React.createElement(
                "button",
                {
                  type: "button",
                  className: "dash-file-uploader__button dash-file-uploader__button--quiet",
                  onClick: clearCompleted
                },
                icon("trash"),
                React.createElement("span", null, "Clear completed")
              )
            : null,
          queuedCount
            ? React.createElement(
                "button",
                {
                  type: "button",
                  className: "dash-file-uploader__button dash-file-uploader__button--primary",
                  disabled: Boolean(disabled || activeCount),
                  onClick: startUpload
                },
                icon("upload"),
                React.createElement(
                  "span",
                  null,
                  `Upload ${queuedCount} ${queuedCount === 1 ? "file" : "files"}`
                )
              )
            : null
        ),
        queueRows.map((row) => {
          const progressStatus = [
            "queued",
            "preparing",
            "uploading",
            "finalizing",
            "completed"
          ].includes(row.status);
          const percentage =
            row.status === "completed"
              ? 100
              : row.size > 0
                ? Math.min(99, Math.floor(((row.loaded || 0) / row.size) * 100))
                : 0;
          const statusLabel = {
            queued: "Queued",
            preparing: "Preparing",
            uploading: "Uploading",
            finalizing: "Finishing",
            completed: "Complete",
            failed: "Upload failed",
            cancelled: "Cancelled",
            duplicate: "Duplicate",
            type: "Invalid file type",
            size: "File too large",
            limit: "Queue limit reached",
            invalid: "Cannot upload"
          }[row.status] || "Queued";
          const isActive = ["uploading", "preparing", "finalizing"].includes(row.status);
          const canRetry = ["failed", "cancelled"].includes(row.status) && row.retryable;
          const canCancel = isActive && row.sessionReady;
          const canRemove = !isActive && !(row.status === "queued" && row.batchId);
          const isRejected = [
            "failed",
            "cancelled",
            "duplicate",
            "type",
            "size",
            "limit",
            "invalid"
          ].includes(row.status);
          const statusIcon = row.status === "completed"
            ? "check"
            : isRejected
              ? "alert"
              : fileIcon(row);
          const progressLabel =
            row.status === "completed"
              ? `${formatBytes(row.size)} uploaded`
              : `${formatBytes(Math.min(row.loaded || 0, row.size))} of ${formatBytes(row.size)} · ${percentage}%${
                  isActive && row.etaSeconds ? ` · ${formatTimeRemaining(row.etaSeconds)}` : ""
                }`;
          return React.createElement(
            "article",
            {
              className: [
                "dash-file-uploader__file",
                `dash-file-uploader__file--${row.status}`
              ].join(" "),
              "data-testid": "upload-file-row",
              key: row.id
            },
            React.createElement(
              "span",
              {
                className: `dash-file-uploader__file-icon dash-file-uploader__file-icon--${row.status}`,
                "aria-hidden": "true"
              },
              icon(statusIcon)
            ),
            React.createElement(
              "div",
              { className: "dash-file-uploader__file-main" },
              React.createElement(
                "div",
                { className: "dash-file-uploader__file-heading" },
                React.createElement("strong", { className: "dash-file-uploader__file-name" }, row.name),
                React.createElement(
                  "span",
                  { className: "dash-file-uploader__file-size" },
                  formatBytes(row.size)
                )
              ),
              React.createElement(
                "div",
                { className: "dash-file-uploader__file-status", role: "status" },
                React.createElement(
                  "span",
                  { className: `dash-file-uploader__status-label dash-file-uploader__status-label--${row.status}` },
                  statusLabel
                ),
                row.message
                  ? React.createElement("span", { className: "dash-file-uploader__file-message" }, row.message)
                  : null
              ),
              progressStatus
                ? React.createElement(
                    "div",
                    { className: "dash-file-uploader__file-progress" },
                    React.createElement("progress", {
                      max: 100,
                      value: percentage,
                      "aria-label": `${row.name} upload progress`,
                      "data-testid": "upload-file-progress"
                    }),
                    React.createElement("span", null, progressLabel)
                  )
                : null
            ),
            React.createElement(
              "div",
              { className: "dash-file-uploader__file-actions" },
              canRetry
                ? React.createElement(
                    "button",
                    {
                      type: "button",
                      className: "dash-file-uploader__button",
                      "aria-label": `Retry ${row.name}`,
                      disabled: Boolean(disabled),
                      onClick: () => retryQueueRow(row)
                    },
                    icon("retry"),
                    React.createElement("span", null, "Retry")
                  )
                : null,
              canCancel
                ? React.createElement(
                    "button",
                    {
                      type: "button",
                      className: "dash-file-uploader__button dash-file-uploader__button--quiet",
                      "aria-label": `Cancel upload batch for ${row.name}`,
                      title: "Cancels this file and other files in the same upload batch.",
                      onClick: () => uppyRef.current?.emit("cancel-all")
                    },
                    icon("close"),
                    React.createElement("span", null, "Cancel")
                  )
                : null,
              canRemove
                ? React.createElement(
                    "button",
                    {
                      type: "button",
                      className: "dash-file-uploader__button dash-file-uploader__button--quiet",
                      "aria-label": `Remove ${row.name}`,
                      onClick: () => removeQueueRow(row)
                    },
                    icon("trash"),
                    React.createElement("span", null, "Remove")
                  )
                : null
            )
          );
        })
      )
    : null;
  const capacityNotice = atCapacity
    ? React.createElement(
        "p",
        { className: "dash-file-uploader__capacity", role: "status" },
        `Maximum of ${maxFiles} files reached. Remove an existing file to add another.`
      )
    : null;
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
    const statusIcon = complete ? "check" : ["failed", "cancelled"].includes(uploadProgress.phase) ? "alert" : "upload";
    progressElement = React.createElement(
      "div",
      {
        className: `dash-file-uploader__progress dash-file-uploader__progress--${uploadProgress.phase}`
      },
      React.createElement("span", { className: "dash-file-uploader__progress-icon" }, icon(statusIcon)),
      React.createElement(
        "div",
        { className: "dash-file-uploader__progress-content" },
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
            `${percent}% · ${formatBytes(uploadProgress.loaded)} of ${formatBytes(uploadProgress.totalBytes)}`
          )
        ),
        React.createElement("progress", {
          "aria-label": "Upload progress",
          className: "dash-file-uploader__progress-bar",
          "data-testid": "upload-progress",
          max,
          value
        })
      )
    );
  }

  return React.createElement(
    "div",
    {
      className: [
        "dash-file-uploader",
        atCapacity ? "dash-file-uploader--at-capacity" : "",
        className
      ].filter(Boolean).join(" "),
      id,
      style
    },
    dropzone,
    capacityNotice,
    queueElement,
    progressElement
  );
}

FileUploader.propTypes = {
  /** Unique Dash component identifier. */
  id: PropTypes.string.isRequired,
  /** Disable file selection and upload controls. */
  disabled: PropTypes.bool,
  /** Maximum file size accepted by the browser UI. The server remains authoritative. */
  maxFileSize: PropTypes.number,
  /** Maximum number of files allowed in the browser queue. */
  maxFiles: PropTypes.number,
  /** Optional client-side filter; omit or pass [] to allow any file type. This does not validate server-side content. */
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
