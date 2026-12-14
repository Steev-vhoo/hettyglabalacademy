/** What the admin may upload to Vercel Blob (pure; shared by the upload route and the upload button). */

export type UploadKind = "image" | "document";

export const UPLOAD_RULES: Record<UploadKind, { types: string[]; maxMB: number; accept: string; folder: string }> = {
  image: {
    types: ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"],
    maxMB: 10,
    accept: "image/jpeg,image/png,image/webp,image/gif,image/avif",
    folder: "images",
  },
  document: {
    types: [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "image/jpeg",
      "image/png",
      "image/webp",
    ],
    maxMB: 50,
    accept: ".pdf,.docx,.pptx,.xlsx,image/jpeg,image/png,image/webp",
    folder: "resources",
  },
};

export const isUploadKind = (k: unknown): k is UploadKind => k === "image" || k === "document";

/** A safe file name for the upload's path: lower-case letters, digits and dashes, keeping the extension. */
export function uploadPathname(kind: UploadKind, rawName: string) {
  const fileName = rawName.split(/[\\/]/).pop() ?? ""; // just the name, never a folder path
  const dot = fileName.lastIndexOf(".");
  const ext = dot > 0 ? fileName.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) : "";
  const base = (dot > 0 ? fileName.slice(0, dot) : fileName)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "file";
  return `${UPLOAD_RULES[kind].folder}/${base}${ext ? `.${ext}` : ""}`;
}

/** Files we stored ourselves live on Vercel Blob's public host. */
export const isBlobUrl = (url: string) => {
  try {
    return new URL(url).hostname.endsWith(".public.blob.vercel-storage.com");
  } catch {
    return false;
  }
};
