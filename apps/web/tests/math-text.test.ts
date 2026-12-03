import { describe, expect, it } from "vitest";
import { parseBlocks, tokenize } from "@/components/math-text";

describe("tokenize", () => {
  it("splits inline and display math", () => {
    expect(tokenize("a $x$ b $$y$$")).toEqual([
      { kind: "text", text: "a " },
      { kind: "math", tex: "x", display: false },
      { kind: "text", text: " b " },
      { kind: "math", tex: "y", display: true },
    ]);
  });
  it("treats \\$ as a literal and leaves unclosed math as text", () => {
    expect(tokenize("costs \\$5")).toEqual([{ kind: "text", text: "costs $5" }]);
    expect(tokenize("a $x")).toEqual([{ kind: "text", text: "a $x" }]);
  });
});

describe("parseBlocks", () => {
  it("keeps multi-line display math in one paragraph and groups lists", () => {
    const blocks = parseBlocks("Intro\n$$\na\n\nb\n$$\n\n- one\n- two\n\n1. first");
    expect(blocks.map((b) => b.kind)).toEqual(["p", "ul", "ol"]);
  });
});
