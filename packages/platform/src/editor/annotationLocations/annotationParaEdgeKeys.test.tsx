/**
 * The paragraph-edge keys of the gutter view — ← and → stopping on a paragraph's marker and before
 * its leading verse number, Shift+←, Backspace and Delete at those stops — pressed at every caret
 * point around a paragraph boundary, in a document whose display carriers annotations cut into
 * pieces and whose content they cut with marks, and in the same document with no annotations. A
 * press at an annotated caret point must end where a press at one of the plain caret points with
 * the same location ends: the same selection, reported by location, and the same document.
 */
import { $byteWalk, HELD_TYPE, locKey, ORACLE_TYPE } from "./annotationLocations.test-helpers";
import { $heldIndexes, mountInView, MountedInView } from "./annotationLocations.test-helpers";
import { editorView } from "../editorViews.test-helpers";
import { drainNativeSelectionChange } from "../editor-test.utils";
import { installModifyByCharacter } from "../markerEdit/pendingSettledOracle.test-helpers";
import { Usj } from "@eten-tech-foundation/scripture-utilities";
import { act } from "@testing-library/react";
import {
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  LexicalNode,
  NodeKey,
  SELECTION_CHANGE_COMMAND,
} from "lexical";
import { $getSelectedParaMarker, $isCaretHost, $isTypedMarkNode } from "shared";
import { $getLocationFromNode, AnnotationRange, ViewOptions } from "shared-react";
import { describe, expect, it } from "vitest";

const VIEW: ViewOptions = editorView("paragraph-structure");

/** `\p \v 1 first`, `\li2 \v 2 second`, `\q1 third`. */
const doc: Usj = {
  type: "USJ",
  version: "3.1",
  content: [
    { type: "book", marker: "id", code: "GEN" },
    { type: "chapter", marker: "c", number: "1" },
    { type: "para", marker: "p", content: [{ type: "verse", marker: "v", number: "1" }, "first"] },
    {
      type: "para",
      marker: "li2",
      content: [{ type: "verse", marker: "v", number: "2" }, "second"],
    },
    { type: "para", marker: "q1", content: ["third"] },
  ],
};

interface Key {
  name: string;
  key: string;
  shiftKey?: boolean;
}

const KEYS: Key[] = [
  { name: "←", key: "ArrowLeft" },
  { name: "→", key: "ArrowRight" },
  { name: "Shift+←", key: "ArrowLeft", shiftKey: true },
  { name: "Backspace", key: "Backspace" },
  { name: "Delete", key: "Delete" },
];

/** A caret point: an element or text node and an offset in it. */
interface Point {
  key: NodeKey;
  offset: number;
  label: string;
}

/** The caret points of the blocks at `blocks` (indexes into the root's children), in order, each
 * with its location. A typed mark's own points are left out, as `$caretWalk` leaves them. */
function $caretPoints(blocks: readonly number[]): Point[] {
  const out: Point[] = [];
  const push = (node: LexicalNode, offset: number): void => {
    out.push({
      key: node.getKey(),
      offset,
      label: locKey($getLocationFromNode(node, offset, VIEW)),
    });
  };
  const walk = (node: LexicalNode): void => {
    if ($isElementNode(node)) {
      const own = !$isTypedMarkNode(node);
      if (own) push(node, 0);
      node.getChildren().forEach((child, i) => {
        walk(child);
        if (own) push(node, i + 1);
      });
    } else if ($isTextNode(node)) {
      for (let i = 0; i <= node.getTextContentSize(); i++) push(node, i);
    }
  };
  const children = $getRoot().getChildren();
  for (const index of blocks) walk(children[index]);
  return out;
}

/** Where the selection rests: a selected marker, or each end's location (and whether a caret host
 * holds it). */
function $describeSelection(): string {
  const selection = $getSelection();
  const marker = $getSelectedParaMarker(selection);
  if (marker) return `marker ${marker.getTextContent().trim()}`;
  if (!$isRangeSelection(selection)) return "no range";
  const describe = (point: typeof selection.anchor): string => {
    const node = point.getNode();
    if ($isCaretHost(node)) {
      const parent = node.getParentOrThrow();
      return `${locKey($getLocationFromNode(parent, node.getIndexWithinParent(), VIEW))} (host)`;
    }
    return locKey($getLocationFromNode(node, point.offset, VIEW));
  };
  if (selection.isCollapsed()) return describe(selection.anchor);
  return `${describe(selection.anchor)} → ${describe(selection.focus)}`;
}

/** A range over bytes `from` through `to` of `$byteWalk`. */
function $rangeOverBytes(from: number, to: number): AnnotationRange {
  const walk = $byteWalk(VIEW);
  const last = walk[to];
  const end =
    last.offset >= 0
      ? $getLocationFromNode(last.node, last.offset + 1, VIEW)
      : $getLocationFromNode(
          last.node.getParentOrThrow(),
          last.node.getIndexWithinParent() + 1,
          VIEW,
        );
  return { start: walk[from].loc, end };
}

/** The annotations each run sets: every byte from the end of `first` through the start of `third`
 * alone, and ranges crossing between the paragraphs, a glyph, the verse number and the text. The
 * view shows a glyph and a verse number as decorators, held whole; a range over text marks it. */
async function plannedRanges(): Promise<{ name: string; range: AnnotationRange }[]> {
  const probe = await mountInView(doc, VIEW);
  const planned = probe.lexical.getEditorState().read(() => {
    const walk = $byteWalk(VIEW);
    const firstEnd = walk.findIndex(
      (byte) => byte.ch === "t" && byte.node.getTextContent() === "first",
    );
    const secondStart = walk.findIndex((byte) => byte.node.getTextContent() === "second");
    const thirdStart = walk.findIndex((byte) => byte.node.getTextContent() === "third");
    const ranges: { name: string; range: AnnotationRange }[] = [];
    for (let i = firstEnd - 1; i <= thirdStart + 1; i++)
      ranges.push({ name: `byte ${i} ${walk[i].ch}`, range: $rangeOverBytes(i, i) });
    ranges.push(
      { name: "end of first into the glyph", range: $rangeOverBytes(firstEnd - 1, firstEnd + 1) },
      { name: "the glyph into the text", range: $rangeOverBytes(firstEnd + 1, secondStart) },
      {
        name: "the verse number into the text",
        range: $rangeOverBytes(secondStart - 1, secondStart + 1),
      },
      {
        name: "end of second into the next glyph",
        range: $rangeOverBytes(thirdStart - 3, thirdStart - 1),
      },
      {
        name: "the next glyph into its text",
        range: $rangeOverBytes(thirdStart - 1, thirdStart + 1),
      },
    );
    return ranges;
  });
  probe.unmount();
  return planned;
}

/** Mount the document, set `range` when given, and report whether it holds anything. */
async function mount(range?: AnnotationRange): Promise<{ mounted: MountedInView; holds: boolean }> {
  const mounted = await mountInView(doc, VIEW);
  if (!range) return { mounted, holds: true };
  await act(async () => {
    mounted.ref.current?.setAnnotation(range, ORACLE_TYPE, "a");
    await Promise.resolve();
  });
  await act(async () => {
    await drainNativeSelectionChange();
  });
  const holds = mounted.lexical.getEditorState().read(() => $heldIndexes(HELD_TYPE, "a").size > 0);
  return { mounted, holds };
}

/** The blocks around the boundaries under test: the three paragraphs. */
const BLOCKS = [2, 3, 4];

/** Press `key` at caret point `index` of a fresh mount; what the selection and document are then. */
async function press(key: Key, index: number, range?: AnnotationRange): Promise<string> {
  const { mounted } = await mount(range);
  await act(async () => {
    mounted.lexical.update(() => {
      const point = $caretPoints(BLOCKS)[index];
      const node = $getRoot()
        .getChildren()
        .flatMap(function $all(n: LexicalNode): LexicalNode[] {
          return $isElementNode(n) ? [n, ...n.getChildren().flatMap($all)] : [n];
        })
        .find((n) => n.getKey() === point.key);
      if ($isElementNode(node)) node.select(point.offset, point.offset);
      else if ($isTextNode(node)) node.select(point.offset, point.offset);
      mounted.lexical.dispatchCommand(SELECTION_CHANGE_COMMAND, undefined);
    });
    await drainNativeSelectionChange();
  });
  await act(async () => {
    mounted.lexical.getRootElement()?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: key.key,
        shiftKey: key.shiftKey ?? false,
        bubbles: true,
        cancelable: true,
      }),
    );
    await drainNativeSelectionChange();
  });
  const where = mounted.lexical.getEditorState().read($describeSelection);
  const usj = JSON.stringify(mounted.ref.current?.getUsj());
  mounted.unmount();
  return `${where}\n${usj}`;
}

/**
 * The presses known to end apart, matched by case.
 *
 * - Shift+← from the start of a text that opens with a mark, right after a verse number or a
 *   glyph: Lexical extends a selection over a decorator itself only when the decorator is the focus
 *   text's own sibling. From a text inside a mark it leaves the extension to the browser, which
 *   jsdom never makes, so the selection stays where it was.
 * - Delete from the element point just past a mark that ends a paragraph: the merge leaves the
 *   caret past the space that joins the paragraphs, not before it. Lexical's own `deleteCharacter`
 *   measures this delete with `Selection.modify`, which jsdom lacks and this test polyfills by
 *   character; not traced further.
 */
const KNOWN_DIFFERENCES = [
  /: Shift\+← @ \$\.content\[[34]\]\.content\[[01]\]\|offset=0 /,
  /: Delete @ /,
];

/** Every case {@link KNOWN_DIFFERENCES} matches, so a fix, or a new case, shows here. */
const LISTED = [
  "byte 8 t: Delete @ $.content[2].content[1]|offset=5 (point 11)",
  "byte 11 s: Shift+← @ $.content[3].content[1]|offset=0 (point 13)",
  "byte 18 t: Shift+← @ $.content[4].content[0]|offset=0 (point 23)",
  "end of first into the glyph: Delete @ $.content[2].content[1]|offset=5 (point 11)",
  "the glyph into the text: Shift+← @ $.content[3].content[1]|offset=0 (point 13)",
  "the verse number into the text: Shift+← @ $.content[3].content[1]|offset=0 (point 13)",
  "the next glyph into its text: Shift+← @ $.content[4].content[0]|offset=0 (point 23)",
];

describe("paragraph-edge keys at an annotated paragraph boundary (paragraph-structure view)", () => {
  it("end where the same press in the document with no annotations ends", async () => {
    // jsdom has no `Selection.modify`, which Lexical moves the caret past a decorator with.
    installModifyByCharacter();
    const plain = await mount();
    const plainPoints = plain.mounted.lexical.getEditorState().read(() => $caretPoints(BLOCKS));
    plain.mounted.unmount();
    const plainResults = new Map<string, Set<string>>();
    for (const key of KEYS)
      for (const [index, point] of plainPoints.entries()) {
        const id = `${key.name} @ ${point.label}`;
        let set = plainResults.get(id);
        if (!set) plainResults.set(id, (set = new Set()));
        set.add(await press(key, index));
      }

    const failures: string[] = [];
    const listed: string[] = [];
    let compared = 0;
    for (const { name, range } of await plannedRanges()) {
      const annotated = await mount(range);
      const points = annotated.mounted.lexical.getEditorState().read(() => $caretPoints(BLOCKS));
      annotated.mounted.unmount();
      if (!annotated.holds) {
        failures.push(`${name}: holds nothing`);
        continue;
      }
      for (const key of KEYS)
        for (const [index, point] of points.entries()) {
          const expected = plainResults.get(`${key.name} @ ${point.label}`);
          const got = await press(key, index, range);
          compared++;
          if (!expected)
            failures.push(`${name}: ${key.name} @ ${point.label}: no plain caret point there`);
          else if (!expected.has(got)) {
            const id = `${name}: ${key.name} @ ${point.label} (point ${index})`;
            if (KNOWN_DIFFERENCES.some((known) => known.test(id))) listed.push(id);
            else failures.push(`${id}:\n  got ${got}\n  plain ${[...expected].join("\n  plain ")}`);
          }
        }
    }
    expect(compared).toBeGreaterThan(0);
    expect(failures).toEqual([]);
    expect(listed).toEqual(LISTED);
  }, 1_200_000);
});
