/**
 * Copy-to-clipboard helper with telemetry callback.
 * Returns a promise that resolves to true if copy succeeded, false otherwise.
 * The telemetry callback is only invoked on confirmed success.
 */
export async function copyToClipboardWithTelemetry(
  text: string,
  onSuccess: () => void,
  options?: {
    navigator?: Navigator;
    document?: Document;
  }
): Promise<boolean> {
  const nav = options?.navigator ?? (typeof navigator !== "undefined" ? navigator : undefined);
  const doc = options?.document ?? (typeof document !== "undefined" ? document : undefined);

  let copySucceeded = false;
  let fallbackTextarea: HTMLTextAreaElement | null = null;

  // Try primary: Clipboard API
  if (nav?.clipboard) {
    try {
      await nav.clipboard.writeText(text);
      copySucceeded = true;
    } catch {
      // Clipboard API failed, will try fallback below
    }
  }

  // Fallback: document.execCommand("copy")
  if (!copySucceeded && doc) {
    try {
      fallbackTextarea = doc.createElement("textarea");
      fallbackTextarea.value = text;
      fallbackTextarea.style.position = "fixed";
      fallbackTextarea.style.opacity = "0";
      doc.body.appendChild(fallbackTextarea);
      fallbackTextarea.select();
      const execResult = doc.execCommand("copy");
      copySucceeded = execResult === true;
    } catch {
      copySucceeded = false;
    } finally {
      // Always clean up fallback textarea
      if (fallbackTextarea && fallbackTextarea.parentNode) {
        fallbackTextarea.parentNode.removeChild(fallbackTextarea);
      }
    }
  }

  if (copySucceeded) {
    onSuccess();
  }

  return copySucceeded;
}