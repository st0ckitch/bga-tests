/** Downloading a file the server makes (a PDF): fetch it, then hand it to the browser under the server's file name. */

/** The file name the server chose (Content-Disposition), Georgian letters included. */
function filenameOf(res: Response, fallback: string): string {
  const header = res.headers.get("Content-Disposition") ?? "";
  const full = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (full) {
    try {
      return decodeURIComponent(full[1]);
    } catch {
      /* fall back to the plain name */
    }
  }
  return /filename="([^"]+)"/i.exec(header)?.[1] ?? fallback;
}

/** Throws an Error whose message can be shown to the user as it is. */
export async function downloadFile(url: string, fallbackName: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store" });
  } catch {
    throw new Error("The connection was interrupted. Please try again.");
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(res.status === 401 ? "Please sign in again, then try once more." : (body?.error ?? "The PDF could not be made. Please try again."));
  }
  const blobUrl = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = filenameOf(res, fallbackName);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);
}
