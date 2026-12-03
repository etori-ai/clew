/**
 * A file the browser holds (a search's result the server made, D121; a tool's document, D166), saved as a link to it
 * would be saved: an anchor in the document for the moment of the press, since a browser may ignore a press on one
 * outside it, and the object's address let go of a minute later, once the browser has begun to read it, never at once.
 */
export function saveFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.hidden = true;
  document.body.append(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
