export const MAX_TXT_BYTES = 1024 * 1024;

export type TxtAttachment = {
  id: string;
  name: string;
  size: number;
  uploadedAt: string;
  text: string;
};

export type TxtReadResult = { ok: true; attachment: TxtAttachment } | { ok: false; error: string };

export async function readTxtFile(file: File): Promise<TxtReadResult> {
  if (!file.name.toLowerCase().endsWith(".txt") || (file.type !== "" && file.type !== "text/plain")) {
    return { ok: false, error: `${file.name}: only .txt files are supported.` };
  }
  if (file.size === 0) {
    return { ok: false, error: `${file.name}: file is empty.` };
  }
  if (file.size > MAX_TXT_BYTES) {
    return { ok: false, error: `${file.name}: file is larger than 1 MB.` };
  }
  const text = await file.text();
  return {
    ok: true,
    attachment: {
      id: `${file.name}-${file.lastModified}-${file.size}`,
      name: file.name,
      size: file.size,
      uploadedAt: new Date().toISOString(),
      text,
    },
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
