// @vitest-environment node
// (jsdom rewrites `import.meta.url` to an http URL, which breaks the stylesheet read; this test
// only reads a file, so the node environment is the correct one anyway.)
import { readFileSync } from "node:fs";
import { CARET_HOST_ATTRIBUTE } from "shared-react";
import { describe, expect, it } from "vitest";
import { NBSP_STAND_IN_FONT_FAMILY } from "./editor/markerEdit/nbspStandInFont";
import { ACTIVE_EMPTY_CLASS, EMPTY_CLASS } from "./editor/ActiveTextPlugin";

/**
 * Pins the `+`-caller counter rules in `usj-nodes.css` to the `data-note-kind` classification the
 * editor stamps on every rendered note (see `NoteNode.createDOM` and `getNoteKind` in
 * `libs/shared`). PT9's Standard view assigns the footnote caller sequence iff the note style
 * starts with `f` or `ef` and the cross-reference sequence to every other note style (Paratext
 * repo `ParatextInternalShared/ScriptureViews/Standard.xslt` lines 446-449); selecting on the
 * stamped family — instead of enumerating `usfm_<marker>` classes — is what extends the rule to
 * custom note markers. This stylesheet is mirrored into consumers (paranext-core carries a copy),
 * so the selector strings themselves are contract: a drift here silently renumbers callers there.
 */
describe("usj-nodes.css note caller counter rules", () => {
  const css = readFileSync(new URL("./usj-nodes.css", import.meta.url), "utf-8");
  /** The stylesheet with whitespace runs collapsed, so prettier's selector wrapping is ignored. */
  const flatCss = css.replace(/\s+/g, " ");

  it.each([
    [
      `.note[data-note-kind="footnote"] .immutable-note-caller[data-caller="+"] { counter-increment: caller; }`,
    ],
    [
      `.note.collapsed[data-note-kind="footnote"] .immutable-note-caller[data-caller="+"] > button::before { content: counter(caller, note-callers); }`,
    ],
    [
      `.note[data-note-kind="crossref"] .immutable-note-caller[data-caller="+"] { counter-increment: crossref; }`,
    ],
    [
      `.note.collapsed[data-note-kind="crossref"] .immutable-note-caller[data-caller="+"] > button::before { content: counter(crossref, cross-ref-callers); }`,
    ],
  ])("selects `+`-callers by data-note-kind: %s", (rule) => {
    expect(flatCss).toContain(rule);
  });

  it.each([
    [
      `.note:not([data-note-kind]) .immutable-note-caller[data-caller="+"] { counter-increment: caller; }`,
    ],
    [
      `.note.collapsed:not([data-note-kind]) .immutable-note-caller[data-caller="+"] > button::before { content: counter(caller, note-callers); }`,
    ],
  ])("keeps the transitional pre-stamping fallback: %s", (rule) => {
    expect(flatCss).toContain(rule);
  });

  it("no longer enumerates note markers for the counter rules", () => {
    expect(flatCss).not.toContain(`.note.usfm_f .immutable-note-caller`);
    expect(flatCss).not.toContain(`.note.usfm_x .immutable-note-caller`);
  });
});

/**
 * Pins the Scripture text font contract this stylesheet holds up with `generateUsjCss`: the chain
 * lives here as `--usj-font-fallback`, and the generator names it rather than carrying a second
 * copy. The `@font-face` pin is the other half — a face sourced only from `local()` errors wherever
 * the font is not installed, and an erroring face makes the family unusable at that weight and
 * style instead of deferring to a host application's working declaration of it, which is what drops
 * bold and italic Scripture text onto an unrelated system font.
 */
describe("usj-nodes.css Scripture text font", () => {
  const css = readFileSync(new URL("./usj-nodes.css", import.meta.url), "utf-8");
  /**
   * Comments stripped before whitespace is collapsed. Both assertions below are about what the
   * stylesheet DECLARES, and the prose next to those declarations names the same tokens — a
   * `@font-face` the file explains it does not have, a `var()` it explains the shape of — so
   * matching the raw text would let the explanation satisfy or break the pin on the code.
   */
  const declaredCss = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const flatCss = declaredCss.replace(/\s+/g, " ");

  it("publishes the fallback chain as a custom property the generated sheet can name", () => {
    expect(flatCss).toContain(
      `--usj-font-fallback: "Charis SIL", "Times New Roman", "Liberation Serif", "DejaVu Serif", Georgia, serif;`,
    );
    // With the `serif` fallback the generated rules also carry: a bare `var()` whose property is
    // invalid at computed-value time takes the whole declaration down with it. Led by the editor's
    // no-break-space stand-in family: a browser draws U+001A as a visible box unless the FIRST
    // family has a glyph for it.
    expect(flatCss).toMatch(
      new RegExp(
        `\\.usfm\\.formatted-font \\{[^}]*font-family: "${NBSP_STAND_IN_FONT_FAMILY}", var\\(--usj-font-fallback, serif\\);`,
      ),
    );
  });

  it("declares no font faces of its own", () => {
    expect(declaredCss).not.toContain("@font-face");
  });
});

/**
 * Pins the rule that moves a paragraph's leading marker glyph into the gutter. The jsdom tests in
 * `editor/gutterParaMarkers.test.tsx` find that glyph with the per-paragraph half of this selector,
 * and jsdom applies no stylesheet, so a change here would leave them green while the real gutter
 * went blank.
 */
describe("usj-nodes.css gutter paragraph marker", () => {
  const css = readFileSync(new URL("./usj-nodes.css", import.meta.url), "utf-8");
  const flatCss = css.replace(/\s+/g, " ");

  it("shows a paragraph's first non-verse, non-chapter marker in the gutter", () => {
    expect(flatCss).toContain(
      ".psc-gutter-markers .para > .marker:not(.verse):not(.chapter):first-child,",
    );
  });

  // Unregistered, a `4em` gutter resolves in each paragraph's own font size, so a `\mt1` (166%)
  // gets a wider gutter than a `\p`, and its active text box starts outside the editor.
  it.each(["--psc-gutter-width", "--psc-gutter-marker-gap"])(
    "registers %s as a length, so it computes once on the gutter root",
    (property) => {
      expect(flatCss).toMatch(
        new RegExp(`@property ${property} \\{ syntax: "<length>"; inherits: true;`),
      );
    },
  );

  /** The declarations of the rule whose selector list ends with `lastSelector`. */
  function ruleBody(lastSelector: string): string | undefined {
    const start = flatCss.indexOf(`${lastSelector} {`);
    if (start < 0) return undefined;
    const open = start + lastSelector.length + 2;
    // Comments inside the rule carry no braces of their own.
    return flatCss.slice(open, flatCss.indexOf("}", open)).replace(/\/\*.*?\*\//g, "");
  }

  it("ends every marker's visible text the marker gap before the text column", () => {
    const marker = ruleBody(".psc-gutter-markers .book > .marker:first-child");
    // The editor ends each marker's text with a no-break space one `ch` wide (monospace); the box
    // reaches 1ch into the gap so the space, not the text, sits there, whatever the marker's size.
    expect(marker).toContain(
      "right: calc(100% + var(--para-indent) + var(--psc-gutter-marker-gap) - 1ch);",
    );
    // A paragraph's text-indent is for its text: inherited, it would collapse or widen this
    // shrink-to-fit box (a hanging `\q2`'s box would be 0px wide) and shift the glyph in RTL.
    expect(marker).toContain("text-indent: 0;");
    // Gutter-side padding keeps the rest of the marker's gutter row clickable, the glyph unmoved.
    expect(marker).toContain("padding-left: var(--psc-gutter-width);");
    expect(marker).not.toContain("width:");
  });

  it("anchors the marker by its text-facing edge in RTL, its text kept LTR", () => {
    const rtl = ruleBody('.psc-gutter-markers[dir="rtl"] .book > .marker:first-child');
    expect(rtl).toContain("right: auto;");
    expect(rtl).toContain("left: calc(100% + var(--para-indent) + var(--psc-gutter-marker-gap));");
    // The gutter is on the right in RTL, and so is the click-target padding.
    expect(rtl).toContain("padding-left: 0;");
    expect(rtl).toContain("padding-right: var(--psc-gutter-width);");
    expect(rtl).not.toContain("direction: rtl");
  });

  // The marker's click-target padding reaches past the gutter's outer edge in both directions. In
  // RTL that is off the editor's right edge, which a scrolling host container would scroll to.
  it("clips the editor at the gutter's outer edge, without making it a scroll container", () => {
    const gutterRoot = ruleBody(".usfm.psc-gutter-markers");
    expect(gutterRoot).toContain("padding-inline-start: var(--psc-gutter-width);");
    expect(gutterRoot).toContain("overflow-x: clip;");
    expect(gutterRoot).not.toMatch(/overflow(-y)?: (hidden|auto|scroll)/);
  });
});

/**
 * Pins the active text box's inline-end edge just outside the text column. At `0` the stroke sat on
 * the column's last pixels, where a line's last glyph and the caret at its end touched it; further
 * out than 3px, Platform.Bible's character-marker trigger, 4px past the column, covers it.
 */
describe("usj-nodes.css active text box", () => {
  const flatCss = readFileSync(new URL("./usj-nodes.css", import.meta.url), "utf-8").replace(
    /\s+/g,
    " ",
  );

  it("draws the box just past the end of the text column", () => {
    const box = flatCss.match(/\.psc-active-focus \.psc-active-text::after \{([^}]*)\}/)?.[1];
    expect(box).toContain("inset-inline-end: -3px;");
  });
});

describe("usj-nodes.css UnknownNode block box", () => {
  const css = readFileSync(new URL("./usj-nodes.css", import.meta.url), "utf-8");
  /** The stylesheet with comments stripped, so prose about a declaration can't count as it. */
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");

  // `text-indent` is inherited, and a block box applies it to its own first line. A box inside a
  // `\q` paragraph (`text-indent: -10vw`) would otherwise draw its opening `\fig` glyph out past
  // its left edge, and one inside an indented paragraph would leave a gap before the glyph.
  it("does not inherit its paragraph's first-line indent", () => {
    expect(rules).toMatch(/\.marker-editable \.unknown-block\s*\{[^}]*text-indent: 0;/);
  });
});

/**
 * Pins the empty-verse caret rules. The rules hold the line still when the caret lands in an empty
 * verse and draw the caret right after its number, which only layout shows, so jsdom can't test
 * them; what is pinned here is that each load-bearing declaration stays on the selector the editor
 * renders for. paranext-core vendors this sheet, so these strings are contract too.
 */
describe("usj-nodes.css empty-verse caret", () => {
  const css = readFileSync(new URL("./usj-nodes.css", import.meta.url), "utf-8");
  /** The stylesheet without comments, whitespace runs collapsed. */
  const flatCss = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ");
  const activeVerse = `.psc-gutter-markers .verse:not(.marker).${ACTIVE_EMPTY_CLASS}`;
  const host = `[${CARET_HOST_ATTRIBUTE}]`;

  /** The declarations of the rule whose whole selector list is `selector`. */
  function declarations(selector: string): string[] {
    const start = flatCss.indexOf(`} ${selector} {`);
    if (start < 0) throw new Error(`no rule for ${selector}`);
    const body = flatCss.slice(start + selector.length + 4, flatCss.indexOf("}", start + 1));
    return body
      .split(";")
      .map((declaration) => declaration.trim())
      .filter((declaration) => declaration !== "");
  }

  it("sizes the empty verse's ellipsis box from the width variable", () => {
    expect(flatCss).toContain("--psc-empty-verse-ellipsis-width: 18px;");
    expect(
      declarations(
        `.psc-gutter-markers .verse:not(.marker).${EMPTY_CLASS}::after, ${activeVerse}::after`,
      ),
    ).toEqual([
      "display: inline-block",
      "inline-size: var(--psc-empty-verse-ellipsis-width)",
      "text-align: center",
    ]);
  });

  it("keeps the active empty verse's ellipsis, hidden, in its box", () => {
    expect(
      declarations(
        `.psc-gutter-markers .verse.${EMPTY_CLASS}::after, .psc-gutter-markers .verse.${ACTIVE_EMPTY_CLASS}::after`,
      ),
    ).toContain('content: "…"');
    expect(declarations(`${activeVerse}::after`)).toContain("color: transparent");
  });

  it("pulls the host back over the hidden ellipsis by the same width", () => {
    expect(declarations(`${activeVerse} + ${host}`)).toEqual([
      "margin-inline-start: calc(-1 * var(--psc-empty-verse-ellipsis-width))",
      "margin-inline-end: var(--psc-empty-verse-ellipsis-width)",
    ]);
  });

  it("keeps a host after any verse from adding a line break", () => {
    expect(declarations(`.verse + ${host}`)).toEqual(["text-wrap-mode: nowrap"]);
    expect(declarations(`.verse + ${host}::after`)).toEqual(['content: "\\2060"']);
  });
});
