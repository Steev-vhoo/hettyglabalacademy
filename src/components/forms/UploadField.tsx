"use client";

import { upload } from "@vercel/blob/client";
import { useId, useRef, useState } from "react";
import { UPLOAD_RULES, uploadPathname, type UploadKind } from "@/lib/upload-rules";

/**
 * A link field with an "Upload" button: the file goes to Vercel Blob and its address fills the field.
 * The address can still be typed or pasted (e.g. a Google Drive link). Without Blob set up, it's a plain link field.
 */
export function UploadField({
  name, label, kind, defaultValue = "", required, placeholder, uploads, hint,
}: { name: string; label: string; kind: UploadKind; defaultValue?: string; required?: boolean; placeholder?: string; uploads: boolean; hint?: string }) {
  const id = useId();
  const [value, setValue] = useState(defaultValue);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const rules = UPLOAD_RULES[kind];

  async function onFile(f: File | undefined) {
    if (!f) return;
    setError("");
    if (f.size > rules.maxMB * 1024 * 1024) return setError(`That file is too large (max ${rules.maxMB} MB).`);
    setProgress(0);
    try {
      const blob = await upload(uploadPathname(kind, f.name), f, {
        access: "public",
        handleUploadUrl: "/api/blob/upload",
        clientPayload: kind,
        multipart: f.size > 8 * 1024 * 1024,
        onUploadProgress: (p) => setProgress(Math.round(p.percentage)),
      });
      setValue(blob.url);
    } catch (e) {
      setError((e as Error).message || "Upload failed. Please try again.");
    } finally {
      setProgress(null);
      if (file.current) file.current.value = "";
    }
  }

  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <div className="flex gap-2">
        <input className="input min-w-0 flex-1" id={id} name={name} type="url" value={value} onChange={(e) => setValue(e.target.value)} required={required} placeholder={placeholder} />
        {uploads && (
          <>
            <input ref={file} type="file" accept={rules.accept} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => onFile(e.target.files?.[0])} />
            <button type="button" className="btn-outline shrink-0 px-4" disabled={progress !== null} onClick={() => file.current?.click()}>
              {progress !== null ? `${progress}%` : "Upload"}
            </button>
          </>
        )}
      </div>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
      {uploads && <p className="mt-1 text-xs text-muted">Upload a file (up to {rules.maxMB} MB) or paste a link.</p>}
      {error && <p role="alert" className="mt-1.5 text-sm text-[#8a1c1c]">{error}</p>}
      {kind === "image" && value && /^https:\/\//.test(value) && (
        // eslint-disable-next-line @next/next/no-img-element -- small preview of whatever address was entered
        <img src={value} alt="" className="mt-2 max-h-40 rounded-lg border border-line object-cover" />
      )}
    </div>
  );
}
