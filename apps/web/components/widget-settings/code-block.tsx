import { createHighlighterCoreSync } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import html from "shiki/langs/html.mjs";
import theme from "shiki/themes/github-dark-default.mjs";

// A fine-grained Shiki: one grammar, one theme and the JavaScript regex engine
// (no WASM). Synchronous, so the snippet is highlighted on the first render.
const highlighter = createHighlighterCoreSync({
  langs: [html],
  themes: [theme],
  engine: createJavaScriptRegexEngine(),
});

/** A short HTML snippet with syntax colors and line numbers, on a dark surface. */
export function CodeBlock({ code }: { code: string }) {
  const { tokens, fg } = highlighter.codeToTokens(code, {
    lang: "html",
    theme: "github-dark-default",
  });

  return (
    <pre
      // The theme's own text color, for anything it leaves unstyled.
      style={{ color: fg }}
      className="overflow-x-auto bg-code py-4 font-mono text-[13px] leading-6"
    >
      <code>
        {tokens.map((line, index) => (
          <span key={index} className="block pr-(--card-spacing)">
            <span
              aria-hidden
              className="inline-block w-12 pr-4 text-right text-code-muted select-none"
            >
              {index + 1}
            </span>
            {line.map((token) => (
              <span key={token.offset} style={{ color: token.color }}>
                {token.content}
              </span>
            ))}
            {"\n"}
          </span>
        ))}
      </code>
    </pre>
  );
}
