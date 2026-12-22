import { supabase } from "./supabase";

const MIME_BY_EXTENSION = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  gif: "image/gif", avif: "image/avif", heic: "image/heic", heif: "image/heif",
  pdf: "application/pdf", doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv", txt: "text/plain", rtf: "application/rtf",
  zip: "application/zip", "7z": "application/x-7z-compressed",
};

export function normalizeTaskFile(file) {
  const extension = file.name.split(".").pop()?.toLowerCase() || "";
  const contentType = MIME_BY_EXTENSION[extension];
  if (!contentType) throw new Error(file.name + " is not a supported RPTask file type.");
  if (!file.size) throw new Error(file.name + " is empty.");
  if (file.size > 50 * 1024 * 1024) throw new Error(file.name + " is larger than the 50 MB RPTask attachment limit.");
  return file.type === contentType ? file : new File([file], file.name, { type: contentType, lastModified: file.lastModified });
}

async function invokeB2(body) {
  if (!supabase) throw new Error("The RPportal database connection is not configured.");
  const result = await supabase.functions.invoke("b2-files", { body });
  if (result.error) {
    let detail = result.error.message || "Backblaze file request failed.";
    try {
      const context = result.error.context;
      if (context?.json) {
        const payload = await context.json();
        if (payload?.error) detail = payload.error;
      }
    } catch { /* retain the SDK error */ }
    throw new Error(detail);
  }
  if (result.data?.error) throw new Error(result.data.error);
  return result.data || {};
}

export async function uploadB2File(path, file) {
  const normalized = normalizeTaskFile(file);
  const contentType = normalized.type;
  const signed = await invokeB2({ action: "upload-url", path, size: normalized.size, contentType });
  if (!signed.uploadUrl) throw new Error("Backblaze did not provide a secure upload URL.");
  await new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", signed.uploadUrl, true);
    request.setRequestHeader("Content-Type", signed.contentType || contentType);
    request.onload = () => request.status >= 200 && request.status < 300
      ? resolve()
      : reject(new Error("Backblaze rejected the upload (HTTP " + request.status + ")."));
    request.onerror = () => reject(new Error("Could not connect to Backblaze. Check the B2 bucket CORS settings."));
    request.onabort = () => reject(new Error("The upload was cancelled."));
    request.send(normalized);
  });
}

export async function createB2FileUrl(path, expiresIn = 600, options = {}) {
  const result = await invokeB2({
    action: "download",
    path,
    download: options.download === true,
    fileName: options.fileName || "",
  });
  if (!result.signedUrl) throw new Error("A secure Backblaze file link could not be created.");
  return result.signedUrl;
}

export async function removeB2Files(paths) {
  for (const path of Array.from(new Set(paths.map((value) => String(value || "").trim()).filter(Boolean)))) {
    await invokeB2({ action: "delete", path });
  }
}
