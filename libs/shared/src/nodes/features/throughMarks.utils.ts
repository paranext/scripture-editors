/**
 * Reading the tree as if annotation marks were not there. A `TypedMarkNode` is presentation only:
 * wrapping a range of content in one moves the content's text nodes into the mark and cuts a text
 * at the range's edges, but the document — and so every rule that reads "the node after this
 * one", "the text before the caret" or "the run of text this node is part of" — is the same as
 * with no mark at all. These helpers give such a rule the answer the unmarked tree gives: they
 * step into a mark that starts at a boundary and out of a mark that ends there, but never out of
 * any other parent, and they read a display-byte carrier cut into pieces as one node
 * (`displayPieces.state.ts`).
 *
 * Read-only helpers here are safe inside `editor.update()` or either read form unless their doc
 * says Mutating.
 */

import { $lastPiece, $pieceHead } from "./displayPieces.state.js";
import { $isTypedMarkNode } from "./TypedMarkNode.js";
import {
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  ElementNode,
  LexicalNode,
  PointType,
  RangeSelection,
  TextNode,
} from "lexical";

/**
 * The first node, from `node` on in the direction `forward` names, that is not an annotation mark,
 * where `node` is the child of `container` next to a boundary (`null` when the boundary is
 * `container`'s edge): a mark met is entered, and at a mark's edge the walk continues past the
 * mark, but no other element is left. Stepping goes by sibling links only — an index lookup costs
 * the child's position in Lexical, and a caller that walks a whole paragraph with these helpers
 * would pay that at every step. Backwards, a carrier cut into pieces is named by its first piece.
 */
function $stepThroughMarks(
  container: ElementNode | null,
  node: LexicalNode | null,
  forward: boolean,
): LexicalNode | null {
  for (;;) {
    if ($isTypedMarkNode(node)) {
      container = node;
      node = forward ? node.getFirstChild() : node.getLastChild();
    } else if (node) return forward ? node : $pieceHead(node);
    else if ($isTypedMarkNode(container)) {
      node = forward ? container.getNextSibling() : container.getPreviousSibling();
      container = container.getParent();
    } else return null;
  }
}

/**
 * The first node at or after the child boundary `index` of `parent` that is not an annotation
 * mark: a mark that starts there is entered, and a mark that ends there is left — `parent` itself
 * included, when it is a mark — but no other element is. `null` when nothing but the end of the
 * nearest non-mark element follows.
 */
export function $nodeAfterBoundaryThroughMarks(
  parent: ElementNode,
  index: number,
): LexicalNode | null {
  return $stepThroughMarks(parent, parent.getChildAtIndex(index), true);
}

/**
 * The last node before the child boundary `index` of `parent` that is not an annotation mark — the
 * mirror of {@link $nodeAfterBoundaryThroughMarks}. A carrier cut into pieces is named by its
 * first piece.
 */
export function $nodeBeforeBoundaryThroughMarks(
  parent: ElementNode,
  index: number,
): LexicalNode | null {
  return $stepThroughMarks(parent, index > 0 ? parent.getChildAtIndex(index - 1) : null, false);
}

/**
 * The node after `node` as the tree without annotation marks has it: after `node`'s whole carrier
 * (its last piece), out of every mark `node` ends and into every mark that starts there. `null`
 * when `node` is the last thing in its nearest non-mark parent.
 */
export function $nextSiblingThroughMarks(node: LexicalNode): LexicalNode | null {
  const last = $lastPiece(node);
  const parent = last.getParent();
  return parent ? $stepThroughMarks(parent, last.getNextSibling(), true) : null;
}

/**
 * The node before `node` as the tree without annotation marks has it — the mirror of
 * {@link $nextSiblingThroughMarks}. A carrier cut into pieces is named by its first piece.
 */
export function $previousSiblingThroughMarks(node: LexicalNode): LexicalNode | null {
  const head = $pieceHead(node);
  const parent = head.getParent();
  return parent ? $stepThroughMarks(parent, head.getPreviousSibling(), false) : null;
}

/**
 * The run of text `node` is one node of, as the tree without annotation marks reads it: `node`
 * and every adjacent node on either side, through marks, that `isMember` accepts, in document
 * order. A mark cuts a text where its range starts or ends, so a text the unmarked tree holds as
 * ONE node is such a run of several; a rule that reads "this node's text" in the unmarked tree
 * reads the run's text here.
 *
 * @param node - A node of the run (it is included whether or not `isMember` accepts it).
 * @param isMember - Which neighbours continue the run.
 */
export function $textRunThroughMarks(
  node: TextNode,
  isMember: (candidate: LexicalNode) => candidate is TextNode,
): TextNode[] {
  const run = [node];
  for (
    let previous = $previousSiblingThroughMarks(node);
    previous && isMember(previous);
    previous = $previousSiblingThroughMarks(previous)
  )
    run.unshift(previous);
  for (
    let next = $nextSiblingThroughMarks(node);
    next && isMember(next);
    next = $nextSiblingThroughMarks(next)
  )
    run.push(next);
  return run;
}

/** A caret position: a node and an offset into it. */
export interface CaretPlace {
  node: LexicalNode;
  offset: number;
}

/**
 * Where the caret at `point` is in the tree without annotation marks. Lexical resolves a caret it
 * reads at the start of a text node onto the end of the text node directly before it, so with no
 * mark there a caret at the start of a glyph or an attribute value right after content is at the
 * end of that content. Across a mark it cannot: the caret stays at the start of the node after the
 * mark. Read here, that caret is at the end of the text node before it through marks
 * ({@link $previousSiblingThroughMarks}), as the unmarked tree has it; any other point is where it
 * is.
 */
export function $caretPlaceThroughMarks(point: PointType): CaretPlace {
  const node = point.getNode();
  if (point.type === "text" && point.offset === 0 && !$isTextNode(node.getPreviousSibling())) {
    const before = $previousSiblingThroughMarks(node);
    if ($isTextNode(before)) {
      const end = $lastPiece(before);
      return { node: end, offset: end.getTextContentSize() };
    }
  }
  return { node, offset: point.offset };
}

/**
 * Move a collapsed caret to where {@link $caretPlaceThroughMarks} reads it: what Lexical's own
 * resolution does to the same caret, read from the DOM, in a tree with no annotation marks. A
 * no-op for any other selection. Mutating (the selection only): call inside an update.
 */
export function $restCaretThroughMarks(): void {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return;
  const { node, offset } = $caretPlaceThroughMarks(selection.anchor);
  if (node.is(selection.anchor.getNode())) return;
  selection.anchor.set(node.getKey(), offset, "text");
  selection.focus.set(node.getKey(), offset, "text");
}

/**
 * Put a range's start Lexical read onto the start of the text right after an annotation mark back
 * at the end of the mark's content, where it is in the document. Lexical reads a range's start at
 * the end of a mark's text onto the start of the node after the mark, at every read from the
 * screen, including the one an update that inserts makes as it starts; with no mark there the
 * start stays at the end of the content. A start the screen has at the start of that node is
 * where it is, so `$isReadFromEnd` says whether the screen has the start at the end of a given
 * text; without it, every such start is put back. A no-op for a collapsed selection
 * ({@link $restoreCaretAtMarkEnd} restates a caret).
 * Mutating (the selection only): call inside `editor.update()`.
 *
 * @returns Whether the start moved.
 */
export function $restoreRangeStartAtMarkEnd(
  selection: RangeSelection,
  $isReadFromEnd?: (text: LexicalNode) => boolean,
): boolean {
  if (selection.isCollapsed()) return false;
  const start = selection.isBackward() ? selection.focus : selection.anchor;
  if (start.type !== "text" || start.offset !== 0) return false;
  const node = start.getNode();
  if (!$isTypedMarkNode(node.getPreviousSibling())) return false;
  const { node: place, offset } = $caretPlaceThroughMarks(start);
  if (place.is(node) || ($isReadFromEnd && !$isReadFromEnd(place))) return false;
  start.set(place.getKey(), offset, "text");
  return true;
}

/**
 * Restate the ends of a range Lexical read from the screen beside an annotation mark as Lexical
 * reads them in the tree without marks. Lexical moves a range's start at the end of a text into an
 * inline element the text is followed by, and its end at the start of a text into an inline element
 * the text follows or onto the end of a text it follows: a range from the end of a word up into a
 * char span's opener starts inside the span, and one from a paragraph marker's separator up to the
 * start of the content ends in the separator. A mark at that edge hides the neighbour from the
 * rule, so the end stays where it was read: a cut or copy of the first range takes the span's
 * element along, and typing over the second replaces the separator. Read through marks
 * ({@link $nextSiblingThroughMarks}, {@link $previousSiblingThroughMarks}), each end moves as it
 * does with no mark; a display-byte carrier cut into pieces is one node. A collapsed caret is left
 * alone ({@link $restoreCaretAtMarkEnd} restates that); a range's start Lexical read onto the
 * start of the text after a mark from the end of the mark's content is put back there first
 * ({@link $restoreRangeStartAtMarkEnd}, with `$isReadFromEnd`).
 * Mutating (the selection only): call inside `editor.update()`.
 *
 * @returns Whether an end moved.
 */
export function $resolveRangeEndsThroughMarks(
  selection: RangeSelection,
  $isReadFromEnd?: (text: LexicalNode) => boolean,
): boolean {
  if (selection.isCollapsed()) return false;
  const [start, end] = selection.isBackward()
    ? [selection.focus, selection.anchor]
    : [selection.anchor, selection.focus];
  let moved = $restoreRangeStartAtMarkEnd(selection, $isReadFromEnd);
  const isHiddenInlineElement = (
    node: LexicalNode | null,
    rawNeighbour: LexicalNode | null,
  ): node is ElementNode =>
    $isElementNode(node) && !$isTypedMarkNode(node) && node.isInline() && !node.is(rawNeighbour);
  if (start.type === "text") {
    const node = start.getNode();
    if (start.offset === node.getTextContentSize() && $lastPiece(node).is(node)) {
      const next = $nextSiblingThroughMarks(node);
      if (isHiddenInlineElement(next, node.getNextSibling())) {
        start.set(next.getKey(), 0, "element");
        moved = true;
      }
    }
  }
  if (end.type === "text") {
    const node = end.getNode();
    if (end.offset === 0 && $pieceHead(node).is(node)) {
      const previous = $previousSiblingThroughMarks(node);
      if (isHiddenInlineElement(previous, node.getPreviousSibling())) {
        end.set(previous.getKey(), previous.getChildrenSize(), "element");
        moved = true;
      } else if ($isTextNode(previous) && !$lastPiece(previous).is(node.getPreviousSibling())) {
        const last = $lastPiece(previous);
        end.set(last.getKey(), last.getTextContentSize(), "text");
        moved = true;
      }
    }
  }
  return moved;
}

/** Whether `node` is a plain content `TextNode` (not a subclass such as a marker glyph or a
 * verse), the kind of node a mark cuts content text into. */
export function $isPlainTextNode(node: LexicalNode | null | undefined): node is TextNode {
  return $isTextNode(node) && node.getType() === TextNode.getType();
}

/** The nearest ancestor of `node` that is not an annotation mark. */
export function $parentOutsideMarks(node: LexicalNode): ElementNode | null {
  let parent = node.getParent();
  while ($isTypedMarkNode(parent)) parent = parent.getParent();
  return parent;
}

/** The element a selection point's node sits in: the node itself for an element point. */
function $pointParent(point: PointType): ElementNode | null {
  const node = point.getNode();
  return point.type === "element" && $isElementNode(node) ? node : node.getParent();
}

/**
 * Whether `selection`'s two ends sit in different parents only because an annotation mark holds
 * one or both of them: the parents differ, but their nearest non-mark ancestors are one element.
 *
 * The unmarked document has both ends in that one element. Lexical's `insertText` over a range
 * whose ends sit in different INLINE parents treats it as reaching across elements: it climbs to
 * the enclosing block and moves the block's content after the range's end into the start's
 * parent, so a range inside a char span, cut by a mark at either end, pulls the paragraph's text
 * after the span into the span. Removing such a range first (`RangeSelection.removeText`, which
 * walks the range node by node) leaves a caret the insertion then types at, as in the unmarked
 * document.
 */
export function $isRangeSplitByMarks(selection: RangeSelection): boolean {
  const anchorParent = $pointParent(selection.anchor);
  const focusParent = $pointParent(selection.focus);
  if (!anchorParent || !focusParent || anchorParent.is(focusParent)) return false;
  if (!$isTypedMarkNode(anchorParent) && !$isTypedMarkNode(focusParent)) return false;
  const anchorOutside = $isTypedMarkNode(anchorParent)
    ? $parentOutsideMarks(anchorParent)
    : anchorParent;
  const focusOutside = $isTypedMarkNode(focusParent)
    ? $parentOutsideMarks(focusParent)
    : focusParent;
  return !!anchorOutside && !!focusOutside && anchorOutside.is(focusOutside);
}

/**
 * Where a caret goes once a range starting at an edge of an annotation mark's text is removed: at
 * that edge of the text when it is still there — where Lexical types beside the mark, outside it, as
 * at any mark's edge — or else, the mark gone with its text, at the place the outermost mark it
 * starts or ends stood: the end of the content text before it, when there is one, or an element
 * point there. `undefined` when `point` is at no mark's edge.
 */
function $caretAfterRemoval(point: PointType): (() => void) | undefined {
  if (point.type !== "text") return undefined;
  const text = point.getNode();
  const isAtStart = point.offset === 0;
  const isAtEnd = point.offset === text.getTextContentSize();
  let node: LexicalNode = text;
  let parent = node.getParent();
  let outer: LexicalNode | undefined;
  while (
    $isTypedMarkNode(parent) &&
    ((isAtStart && node.is(parent.getFirstChild())) || (isAtEnd && node.is(parent.getLastChild())))
  ) {
    outer = parent;
    node = parent;
    parent = parent.getParent();
  }
  const element = parent;
  if (!outer || !element) return undefined;
  const mark = outer;
  const before = mark.getPreviousSibling();
  return () => {
    if ($isTextNode(text) && text.isAttached()) {
      const offset = isAtStart ? 0 : text.getTextContentSize();
      text.select(offset, offset);
      return;
    }
    if (!element.isAttached()) return;
    const left = isAtStart || !mark.isAttached() ? before : mark;
    // At the end of the content text before the gone mark, as the removal leaves a caret with no
    // mark: an element point between two inline nodes makes a node insertion split the span (and
    // a note around it) to put its nodes at the block's level, outside them.
    if ($isPlainTextNode(left) && left.isAttached() && left.getParent()?.is(element)) {
      const end = left.getTextContentSize();
      left.select(end, end);
      return;
    }
    const offset = left?.isAttached() ? left.getIndexWithinParent() + 1 : 0;
    element.select(offset, offset);
  };
}

/**
 * Where a caret goes once a range starting in a `token` or `segmented` text, such as a paragraph
 * marker's separator, is removed: an element point where that text stood, since
 * `RangeSelection.insertText` replaces such a text whole with a text of its own in its place,
 * rather than typing at the end of the node before it (a glyph, which would take it in).
 * `undefined` when `point` is in no such text.
 */
function $caretWhereTokenStood(point: PointType): (() => void) | undefined {
  if (point.type !== "text") return undefined;
  const text = point.getNode();
  if (!$isTextNode(text) || (!text.isToken() && !text.isSegmented())) return undefined;
  const parent = text.getParent();
  const before = text.getPreviousSibling();
  if (!parent) return undefined;
  return () => {
    if (text.isAttached() || !parent.isAttached()) return;
    const offset = before?.getParent()?.is(parent) ? before.getIndexWithinParent() + 1 : 0;
    parent.select(offset, offset);
  };
}

/**
 * Remove `selection`'s range keeping the content text it starts in, trimmed to the bytes before the
 * range, with the caret at that text's end: `RangeSelection.insertText` types into the text a range
 * starts in, and the editor reads that text as the same text edited (a char span's first text keeps
 * the place of its structural separator), where removing it whole and typing into a new or the next
 * text would read as different text. Returns `false`, removing nothing, when the range does not
 * start in a content text (a `token` or `segmented` text is none).
 * Mutating: call inside `editor.update()`.
 */
function $removeKeepingStartText(selection: RangeSelection): boolean {
  const [start, end] = selection.isBackward()
    ? [selection.focus, selection.anchor]
    : [selection.anchor, selection.focus];
  if (start.type !== "text") return false;
  const text = start.getNode();
  if (!$isPlainTextNode(text) || text.isToken() || text.isSegmented()) return false;
  const { offset } = start;
  const size = text.getTextContentSize();
  const [endKey, endOffset, endType] = [end.key, end.offset, end.type];
  selection.anchor.set(text.getKey(), size, "text");
  selection.focus.set(endKey, endOffset, endType);
  if (!selection.isCollapsed()) selection.removeText();
  const kept = text.getLatest();
  if (!kept.isAttached()) return true;
  kept.spliceText(offset, kept.getTextContentSize() - offset, "", false);
  kept.select(offset, offset);
  return true;
}

/**
 * Remove `selection`'s range, before text replaces it, when the replacement would not go where it
 * goes with no mark: its ends sit in different parents only because a mark holds one of them
 * ({@link $isRangeSplitByMarks}), or it starts at an edge of a mark's text. Lexical replaces a
 * range in a parent that takes no text before or after it (a mark) by clearing it and typing at
 * the place it then resolves, which is past the node before the mark (into a glyph's run) rather
 * than where the range was. So the range is removed here, and a caret that started at a mark's
 * edge is put back at that edge ({@link $caretAfterRemoval}), where the text typed next goes
 * beside the mark as with no mark.
 *
 * A range starting in a content text keeps that text, trimmed to the bytes before the range, with
 * the caret at its end ({@link $removeKeepingStartText}), as Lexical's removal with no mark keeps
 * it, rather than leaving the caret at the end of the node before it (a glyph, which would take
 * the inserted text or nodes in). With `isReplacedByText`, for a range that text typed or pasted
 * replaces (`insertText`), one starting in a `token` or `segmented` text such as a paragraph
 * marker's separator leaves the caret where that text stood ({@link $caretWhereTokenStood}), since
 * `insertText` replaces such a text whole in its place.
 *
 * Mutating: call inside `editor.update()`, before the insertion that replaces the range.
 *
 * @returns Whether the range was removed.
 */
export function $removeRangeHeldByMarks(
  selection: RangeSelection,
  isReplacedByText = false,
): boolean {
  if (selection.isCollapsed()) return false;
  const start = selection.isBackward() ? selection.focus : selection.anchor;
  const $placeCaret = $caretAfterRemoval(start);
  if (!$placeCaret && !$isRangeSplitByMarks(selection)) return false;
  if (!$placeCaret && $removeKeepingStartText(selection)) return true;
  const $placeAfter = $placeCaret ?? (isReplacedByText ? $caretWhereTokenStood(start) : undefined);
  selection.removeText();
  $placeAfter?.();
  return true;
}

/**
 * Put a collapsed element-point caret just past an annotation mark at the end of the text the mark
 * ends with, where the caret is with no mark there: the end of that text, not a boundary of the
 * mark's parent. An edit Lexical makes at an element point moves the point past what it inserts
 * there (the space a merged paragraph is joined with), where the same edit at the end of a text
 * leaves the caret in front of it. A mark whose content ends in no text (a note) is left alone.
 * Returns whether it moved. Mutating (the selection only).
 */
export function $restCaretPastMarkInText(selection: RangeSelection): boolean {
  const { anchor } = selection;
  if (!selection.isCollapsed() || anchor.type !== "element") return false;
  const parent = anchor.getNode();
  if (!$isElementNode(parent) || !$isTypedMarkNode(parent.getChildAtIndex(anchor.offset - 1)))
    return false;
  const before = $nodeBeforeBoundaryThroughMarks(parent, anchor.offset);
  if (!$isTextNode(before)) return false;
  const end = $lastPiece(before);
  const offset = end.getTextContentSize();
  anchor.set(end.getKey(), offset, "text");
  selection.focus.set(end.getKey(), offset, "text");
  return true;
}

/**
 * Put a collapsed caret Lexical read onto the start of the text node right after an annotation
 * mark back at the end of the mark's content, where it is in the document
 * ({@link $caretPlaceThroughMarks}). Returns whether it moved.
 *
 * Lexical reads the caret back from the screen after every commit. A caret at the end of an inline
 * element's last text, when the element takes no text after it (a mark does not), is read onto the
 * start of the text node after the element, and a caret placed at that start stays there, since
 * the node before it is the mark, not a text. When that node is a glyph or an attribute run, its
 * start is a different place from the content's end: what the caret reports, what a delete from it
 * removes and where a typed byte goes (into the run, pending it) would be the display bytes'. With
 * no mark there, the same caret is read back to the end of the content text (Lexical moves a caret
 * at a text's start onto the end of the text before it), which is where this puts it. Text typed
 * at a glyph's start in the same update, before any handler runs, still goes before the glyph, not
 * into it (`MarkerNode.canInsertTextBefore`).
 *
 * Mutating: call where the selection may be changed (a selection-change or insertion command
 * handler).
 */
export function $restoreCaretAtMarkEnd(selection: RangeSelection): boolean {
  const { anchor } = selection;
  if (!selection.isCollapsed() || anchor.type !== "text" || anchor.offset !== 0) return false;
  if (!$isTypedMarkNode(anchor.getNode().getPreviousSibling())) return false;
  const { node, offset } = $caretPlaceThroughMarks(anchor);
  if (node.is(anchor.getNode())) return false;
  anchor.set(node.getKey(), offset, "text");
  selection.focus.set(node.getKey(), offset, "text");
  return true;
}
