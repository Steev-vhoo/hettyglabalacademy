import "server-only";
import { del } from "@vercel/blob";
import { isBlobUrl } from "./upload-rules";

/** Uploads are switched on when the Vercel Blob store is connected to the project (it sets BLOB_READ_WRITE_TOKEN). */
export const blobEnabled = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN);

/** Removes a file we uploaded, when the thing using it is deleted. Links to other sites are left alone. Never throws. */
export async function deleteUploaded(url: string | null | undefined) {
  if (!url || !blobEnabled() || !isBlobUrl(url)) return;
  try {
    await del(url);
  } catch (e) {
    console.error("[blob] delete failed", e);
  }
}
