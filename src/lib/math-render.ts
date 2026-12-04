import katex from "katex";

/**
 * Safe KaTeX SSR + Client math renderer.
 * Uses throwOnError: false so malformed user drafts never crash Studio live preview.
 */
export function renderLatexToHtml(expression: string, displayMode: boolean): string {
  const trimmed = expression.trim();
  if (!trimmed) return "";

  try {
    return katex.renderToString(trimmed, {
      displayMode,
      output: "htmlAndMathml",
      strict: "ignore",
      throwOnError: false,
      trust: false,
    });
  } catch {
    return trimmed
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }
}
