import katex from "katex";
import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Renders the small Markdown + LaTeX subset used in questions and solutions:
 * paragraphs (blank-line separated), "- " bullet lists, "1. " numbered lists, **bold**,
 * inline math $...$ and display math $$...$$. Works in server and client components.
 * Text is escaped by React; math is rendered by KaTeX with trust disabled.
 */

type Inline = { kind: "text"; text: string } | { kind: "math"; tex: string; display: boolean };

function renderMath(tex: string, display: boolean): string {
  return katex.renderToString(tex, { displayMode: display, throwOnError: false, trust: false, strict: "ignore" });
}

/** Splits a string into text and math segments. `\$` is a literal dollar sign. */
export function tokenize(src: string): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  let i = 0;
  const flush = () => {
    if (buf) out.push({ kind: "text", text: buf });
    buf = "";
  };
  while (i < src.length) {
    if (src[i] === "\\" && src[i + 1] === "$") {
      buf += "$";
      i += 2;
      continue;
    }
    if (src[i] === "$") {
      const display = src[i + 1] === "$";
      const delim = display ? "$$" : "$";
      const start = i + delim.length;
      let j = start;
      while (j < src.length) {
        if (src[j] === "\\") {
          j += 2;
          continue;
        }
        if (src.startsWith(delim, j)) break;
        j++;
      }
      if (j >= src.length) {
        buf += src.slice(i);
        break;
      }
      flush();
      out.push({ kind: "math", tex: src.slice(start, j), display });
      i = j + delim.length;
      continue;
    }
    buf += src[i];
    i++;
  }
  flush();
  return out;
}

function renderText(text: string, key: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, idx) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={`${key}-${idx}`}>{part.slice(2, -2)}</strong>
    ) : (
      <React.Fragment key={`${key}-${idx}`}>{part}</React.Fragment>
    ),
  );
}

function InlineContent({ src }: { src: string }) {
  return (
    <>
      {tokenize(src).map((t, i) =>
        t.kind === "text" ? (
          renderText(t.text, String(i))
        ) : t.display ? (
          <span key={i} className="block" dangerouslySetInnerHTML={{ __html: renderMath(t.tex, true) }} />
        ) : (
          <span key={i} dangerouslySetInnerHTML={{ __html: renderMath(t.tex, false) }} />
        ),
      )}
    </>
  );
}

type Block = { kind: "p"; text: string } | { kind: "ul" | "ol"; items: string[] };

/** Groups lines into paragraphs and lists. Math blocks may span lines. */
export function parseBlocks(src: string): Block[] {
  const blocks: Block[] = [];
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  let para: string[] = [];
  let list: { kind: "ul" | "ol"; items: string[] } | null = null;
  const flushPara = () => {
    if (para.length) blocks.push({ kind: "p", text: para.join("\n") });
    para = [];
  };
  const flushList = () => {
    if (list) blocks.push(list);
    list = null;
  };
  for (const line of lines) {
    const ul = /^\s*[-*]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+\.\s+(.*)$/.exec(line);
    const inDisplayMath = (para.join("\n").match(/\$\$/g)?.length ?? 0) % 2 === 1;
    if (!inDisplayMath && (ul || ol)) {
      flushPara();
      const kind = ul ? "ul" : "ol";
      if (!list || list.kind !== kind) {
        flushList();
        list = { kind, items: [] };
      }
      list.items.push((ul ?? ol)![1]);
    } else if (!inDisplayMath && line.trim() === "") {
      flushPara();
      flushList();
    } else if (list && /^\s{2,}\S/.test(line)) {
      list.items[list.items.length - 1] += "\n" + line.trim();
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara();
  flushList();
  return blocks;
}

export function MathText({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2 leading-relaxed [overflow-wrap:anywhere]", className)}>
      {parseBlocks(text).map((b, i) =>
        b.kind === "p" ? (
          <p key={i}>
            <InlineContent src={b.text} />
          </p>
        ) : b.kind === "ul" ? (
          <ul key={i} className="ml-5 list-disc space-y-1">
            {b.items.map((it, j) => (
              <li key={j}>
                <InlineContent src={it} />
              </li>
            ))}
          </ul>
        ) : (
          <ol key={i} className="ml-5 list-decimal space-y-1">
            {b.items.map((it, j) => (
              <li key={j}>
                <InlineContent src={it} />
              </li>
            ))}
          </ol>
        ),
      )}
    </div>
  );
}

/** Single-line variant for options and short labels. */
export function MathInline({ text }: { text: string }) {
  return <InlineContent src={text} />;
}
