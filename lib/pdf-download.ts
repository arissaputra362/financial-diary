/**
 * Open or save a generated PDF without sending the user through a file manager
 * first.
 *
 * Phones often block a popup opened after the awaited PDF build. When that
 * happens, openPdfBlob navigates the current tab instead: mobile browsers hand
 * the blob to their built-in PDF viewer, and the Back button returns to the
 * app. Desktop keeps a download fallback so it never replaces the page.
 */

function saveBlob(url: string, filename: string): void {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

/** Save the PDF with its proper filename, including on phones. */
export function downloadPdfBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  saveBlob(url, filename);
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function openPdfBlob(blob: Blob, filename: string): Promise<void> {
  const url = URL.createObjectURL(blob);
  const revokeLater = () => window.setTimeout(() => URL.revokeObjectURL(url), 60_000);

  /*
    Do not pass `noopener`: it makes window.open return null even when the tab
    did open, which used to run the download fallback as well and left mobile
    users with a saved file. Sever the opener manually instead.
  */
  const opened = window.open(url, "_blank");
  if (opened) {
    try {
      opened.opener = null;
    } catch {
      /* Cross-origin viewers may refuse; the tab is already open. */
    }
    revokeLater();
    return;
  }

  if (window.matchMedia("(pointer: coarse)").matches) {
    /* Same-tab navigation is not popup-blocked and opens the native PDF viewer. */
    window.location.assign(url);
    revokeLater();
    return;
  }

  saveBlob(url, filename);
  revokeLater();
}
