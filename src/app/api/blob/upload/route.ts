import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { blobEnabled } from "@/lib/blob";
import { isUploadKind, UPLOAD_RULES } from "@/lib/upload-rules";

export const dynamic = "force-dynamic";

/**
 * Issues short-lived upload tokens to the admin's browser, which then sends the file straight to Vercel Blob
 * (so large PDFs don't go through this server and its 4.5 MB request limit). Admin only.
 */
export async function POST(request: Request) {
  if (!blobEnabled()) return NextResponse.json({ error: "File uploads aren't set up yet." }, { status: 503 });
  const body = (await request.json()) as HandleUploadBody;
  try {
    const json = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const session = await getSession();
        if (session?.role !== "admin") throw new Error("Only the admin can upload files.");
        const kind = isUploadKind(clientPayload) ? clientPayload : null;
        if (!kind || !pathname.startsWith(`${UPLOAD_RULES[kind].folder}/`)) throw new Error("Unexpected upload.");
        return {
          allowedContentTypes: UPLOAD_RULES[kind].types,
          maximumSizeInBytes: UPLOAD_RULES[kind].maxMB * 1024 * 1024,
          addRandomSuffix: true,
        };
      },
    });
    return NextResponse.json(json);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
