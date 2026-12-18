import { $isSomeVerseNode, SomeVerseNode } from "../../nodes/usj";
import { $isBookOrChapterLine } from "./bookAndChapterLines.utils";
import { $isOpaqueBlockNode, $rangeReachesIntoOpaqueBlock } from "./OpaqueBlockGuardPlugin";
import { $placeCaretAtParaContentStart } from "./ParaMarkerPrefixCursorGuardPlugin";
import { $findMatchingParent } from "@lexical/utils";
import {
  $createTextNode,
  $getSelection,
  $isDecoratorNode,
  $isElementNode,
  $isNodeSelection,
  $isRangeSelection,
  $isTextNode,
  BaseSelection,
  ElementNode,
  LexicalNode,
  NodeKey,
  PointType,
  RangeSelection,
} from "lexical";
import {
  $caretHostAtBoundary,
  $createImpliedParaNode,
  $createParaNode,
  $getSelectableParaMarker,
  $getSelectedParaMarkerPara,
  $isCaretHost,
  $isGutterMarkerNode,
  $isImmutableChapterNode,
  $isImpliedParaNode,
  $isMarkerNode,
  $isMarkerTrailingSeparator,
  $isParaLikeNode,
  $isParaNode,
  $isSomeChapterNode,
  $isSomeParaNode,
  $isSynthesizedMarkerNode,
  $isTypedMarkNode,
  $lastPiece,
  $logicalNextSibling,
  $logicalOffset,
  $logicalPreviousSibling,
  $logicalText,
  $nodeBeforeBoundaryThroughMarks,
  $pieceHead,
  $placeCaretAtBoundary,
  ParaLikeNode,
  ParaNode,
  SomeParaNode,
} from "shared";

/**
 * Update tag for a delete the user has already confirmed: `StructureKeyboardPlugin`'s own fire of an
 * armed selection delete, and a delete replayed after the user answered a question about it (the
 * hidden-content guard's). Under `"guarded"` protection a `DELETE_CHARACTER_COMMAND` dispatched in an
 * update carrying it goes ahead rather than arming the two-step delete again. Add it with
 * `$addUpdateTag` inside the update that dispatches the delete.
 */
export const CONFIRMED_DELETE_TAG = "confirmed-delete";

/** Editing operations that can alter block structure. */
export type EditIntent = "insertParagraph" | "deleteBackward" | "deleteForward" | "insertText";

/** The editing operations that delete: Backspace and Delete. */
export type DeleteIntent = Extract<EditIntent, "deleteBackward" | "deleteForward">;

/** What a structural delete keystroke would act on. */
export type DeleteTarget =
  | { kind: "verse"; node: SomeVerseNode }
  | { kind: "para"; node: SomeParaNode };

/** A snapshot of one RangeSelection endpoint, used to detect whether a latched range still holds. */
export interface PointSnapshot {
  key: NodeKey;
  offset: number;
  type: "text" | "element";
}

/** A snapshot of a RangeSelection's two endpoints. */
export interface RangeSnapshot {
  anchor: PointSnapshot;
  focus: PointSnapshot;
}

/**
 * The endpoints of `selection` as they are now, unaffected by later moves of its points.
 *
 * Read-only: safe in any read — `editor.getEditorState().read()`, an `editor.update()`, or a
 * command handler.
 */
export function $rangeSnapshot({ anchor, focus }: RangeSelection): RangeSnapshot {
  const point = ({ key, offset, type }: PointSnapshot): PointSnapshot => ({ key, offset, type });
  return { anchor: point(anchor), focus: point(focus) };
}

/** Whether `point` (a live selection point, or another snapshot) is the one `snapshot` recorded. */
export function isSamePoint(point: PointSnapshot, snapshot: PointSnapshot): boolean {
  return (
    point.key === snapshot.key && point.offset === snapshot.offset && point.type === snapshot.type
  );
}

/** Snapshots `point`, so a later selection can be checked against it. */
export function snapshotPoint(point: PointSnapshot): PointSnapshot {
  return { key: point.key, offset: point.offset, type: point.type };
}

/**
 * What an armed paragraph delete will do, which the host names in its hint: join the paragraph to
 * the one before it, pull the next paragraph up into the current one, or remove an empty paragraph.
 */
export type ParaDeleteEffect = "joinPreviousPara" | "joinNextPara" | "removeEmptyPara";

/** A pending two-step delete: the armed target's kind + the intent that armed it. */
export interface ArmedDelete {
  kind: "verse" | "para" | "selection";
  intent: DeleteIntent;
  /** verse/para: the target node's key. selection: the first verse marker key in the range. */
  key: NodeKey;
  /** para only: what the second press will do. */
  paraEffect?: ParaDeleteEffect;
  /** para only: the direction the second press acts in (see {@link $paraDeleteIntent}). */
  paraIntent?: DeleteIntent;
  /**
   * selection: the armed range's endpoints. para, when the paragraph shows no marker to select:
   * the caret's, which the arm leaves where it was.
   */
  anchor?: PointSnapshot;
  focus?: PointSnapshot;
}

/**
 * Maps a keydown to the structural edit it would cause, or undefined for non-editing keys.
 * Deliberately does NOT early-return on Alt/Ctrl/Meta for Backspace/Delete — Alt/Cmd+Backspace
 * (delete-word / delete-line) are destructive and must be classified as deletions.
 */
export function keyDownToIntent(event: KeyboardEvent): EditIntent | undefined {
  if (event.key === "Enter" && !event.shiftKey) return "insertParagraph";
  if (event.key === "Backspace") return "deleteBackward";
  if (event.key === "Delete") return "deleteForward";
  // Printable character with no command modifier. Alt allowed (special chars on some layouts).
  if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) return "insertText";
  return undefined;
}

/**
 * Returns the block (ParaNode, ImpliedParaNode, or the `\id` line's BookNode) that contains
 * `node`, if any. `ParaLike`, not `SomePara`: the `\id` line is content like any paragraph's —
 * protected mode must recognize it as a block boundary too, or a Delete at the line's own end,
 * or a selection spanning from it into the next real paragraph, merges right through it.
 *
 * Read-only: safe in any read or update.
 */
export function $getParaAncestor(node: LexicalNode | null | undefined): LexicalNode | undefined {
  if (!node) return undefined;
  if ($isParaLikeNode(node)) return node;
  const para = $findMatchingParent(node, (n: LexicalNode) => $isParaLikeNode(n));
  return para ?? undefined;
}

/**
 * True when the selection covers more than one paragraph block, or covers a chapter marker — a
 * root-level block of its own that no paragraph contains, so the paragraph count alone misses it.
 *
 * Read-only: safe in any read — `editor.getEditorState().read()`, an `editor.update()`, or a
 * command handler.
 */
export function $selectionSpansBlockBoundary(selection: BaseSelection): boolean {
  if (!$isRangeSelection(selection)) return false;
  const paraKeys = new Set<string>();
  for (const node of selection.getNodes()) {
    if (!selection.isCollapsed() && $isSomeChapterNode(node)) return true;
    const para = $getParaAncestor(node);
    if (para) paraKeys.add(para.getKey());
  }
  return paraKeys.size > 1;
}

/**
 * Moves a NON-collapsed selection's earlier endpoint off the element point in FRONT of its
 * paragraph's gutter glyph — where a line delete's extension lands on a line with no verse — to the
 * content boundary just past the glyph, so removing the range removes only the line's text. Without
 * this the glyph goes too, and `ParaMarkerPrefixGuardPlugin` rebuilds it as a new node.
 *
 * Mutating: call inside `editor.update()` (a command listener already runs inside one).
 */
export function $narrowSelectionPastGutterGlyph(selection: RangeSelection): void {
  if (selection.isCollapsed()) return;
  $movePointPastGutterGlyph(selection.isBackward() ? selection.focus : selection.anchor);
}

/**
 * Moves a COLLAPSED caret at `(para, 0)` — in front of its paragraph's gutter glyph, where an arrow
 * key from the line before leaves it — to the content boundary just past the glyph, so a forward
 * delete from it removes the line's first character rather than the glyph (which
 * `ParaMarkerPrefixGuardPlugin` would rebuild as a new node, an edit with nothing to show for it).
 * Left in place when only a display-only node follows the glyph (see
 * {@link $shouldBlockStructuralEdit}, which refuses a forward delete there).
 *
 * Mutating: call inside `editor.update()` (a command listener already runs inside one). Also safe
 * on a copy of the selection (`selection.clone()`) in a read, which moves nothing else.
 *
 * @returns Whether the caret was moved.
 */
export function $moveCaretPastGutterGlyph(selection: RangeSelection): boolean {
  const para = $paraWithCaretInFrontOfGlyph(selection);
  if (!para || $isDisplayOnlyPastGlyph(para)) return false;
  $movePointPastGutterGlyph(selection.anchor);
  const { key, offset, type } = selection.anchor;
  selection.focus.set(key, offset, type);
  return true;
}

/** The paragraph a collapsed caret sits in at `(para, 0)`, in front of its gutter glyph. */
function $paraWithCaretInFrontOfGlyph(selection: BaseSelection): ParaNode | undefined {
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return undefined;
  const { anchor } = selection;
  const para = anchor.getNode();
  if (anchor.type !== "element" || anchor.offset !== 0 || !$isParaNode(para)) return undefined;
  return $isGutterMarkerNode(para.getFirstChild()) ? para : undefined;
}

/**
 * Whether what follows `para`'s gutter glyph is display-only — a decorator such as a verse marker
 * or a milestone, or a hidden construct such as a figure — so a forward delete from in front of the
 * glyph would remove it, unseen, rather than any text.
 */
function $isDisplayOnlyPastGlyph(para: ParaNode): boolean {
  const next = para.getChildAtIndex(1);
  return $isDecoratorNode(next) || $isOpaqueBlockNode(next);
}

/** Moves `point` off `(para, 0)` in front of a gutter glyph to just past it; true if it moved. */
function $movePointPastGutterGlyph(point: PointType): boolean {
  const para = point.getNode();
  if (point.type !== "element" || point.offset !== 0 || !$isParaNode(para)) return false;
  if (!$isGutterMarkerNode(para.getFirstChild())) return false;
  const host = $caretHostAtBoundary(para, 1);
  if (host) point.set(host.getKey(), 0, "text");
  else point.set(para.getKey(), 1, "element");
  return true;
}

/**
 * True when the selection includes any verse marker node. A collapsed caret at an element-type
 * point never counts — that is adjacency, not containment (see {@link $adjacentVerseMarker}).
 */
export function $selectionContainsVerseMarker(selection: BaseSelection): boolean {
  // A collapsed range covers no nodes, so a non-empty getNodes() for one is Lexical emulating "the
  // descendant at the caret" — that is adjacency, not containment, and must not block editing.
  // An element-type point is the only collapsed point that can reach that emulation: it is what
  // Lexical falls back to when there is no TextNode to host the caret, as in an empty verse (a verse
  // marker holds no text of its own, and ImmutableVerseNode is a childless decorator leaf, so an
  // empty verse has no text node at all).
  // Text-type points are excluded deliberately: the mutable VerseNode IS a TextNode, so a caret
  // inside one is genuine containment — editing there would rewrite the verse number, which must
  // stay blocked. Widening this to every collapsed caret reopens exactly that.
  // Adjacency for deletes is decided separately by $adjacentVerseMarker, which reads child indices
  // rather than relying on this emulation.
  if (
    $isRangeSelection(selection) &&
    selection.isCollapsed() &&
    selection.anchor.type === "element"
  )
    return false;
  if (!$isRangeSelection(selection) && !$isNodeSelection(selection)) return false;
  return selection.getNodes().some((n) => $isSomeVerseNode(n));
}

/**
 * True when a collapsed caret sits at the very start of its paragraph. A paragraph's own gutter
 * marker glyph is not content, so a caret just past it counts as the start too.
 */
export function $caretAtParaStart(selection: BaseSelection): boolean {
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
  const { anchor } = selection;
  const node = anchor.getNode();
  const para = $getParaAncestor(node);
  if (!para || !$isElementNode(para)) return false;
  const leadingGlyphs = $isGutterMarkerNode(para.getFirstChild()) ? 1 : 0;
  if (node.is(para)) return anchor.offset <= leadingGlyphs;
  // Both offsets of a bare caret host are the same position (see $adjacentVerseMarker).
  if (anchor.offset !== 0 && !$isCaretHost(node)) return false;
  // No content between the caret and the paragraph start.
  let current: LexicalNode | null = node;
  while (current && current.getKey() !== para.getKey()) {
    const previous = current.getPreviousSibling();
    if (previous && !(leadingGlyphs && previous.is(para.getFirstChild()))) return false;
    current = current.getParent();
  }
  return true;
}

/**
 * The paragraph a Backspace from `selection` would remove the gutter marker of: one led by a
 * selectable gutter glyph (see `$getSelectableParaMarker` — so never a paragraph inside a hidden
 * construct such as a sidebar), with a collapsed caret at its start (see {@link $caretAtParaStart})
 * — past the glyph, or before it.
 *
 * Read-only: safe in any read — `editor.getEditorState().read()`, an `editor.update()`, or a
 * command handler.
 */
export function $getGutterParaWithCaretAtStart(
  selection: BaseSelection | null,
): SomeParaNode | undefined {
  if (!selection || !$caretAtParaStart(selection) || !$isRangeSelection(selection)) return;
  const para = $getParaAncestor(selection.anchor.getNode());
  return $isParaNode(para) && $getSelectableParaMarker(para) ? para : undefined;
}

/** True when a collapsed caret sits at the very end of its paragraph. */
export function $caretAtParaEnd(selection: BaseSelection): boolean {
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
  const { anchor } = selection;
  const node = anchor.getNode();
  const para = $getParaAncestor(node);
  if (!para) return false;
  if ($isElementNode(node)) {
    if (anchor.offset !== node.getChildrenSize()) return false;
  } else if (anchor.offset !== node.getTextContentSize() && !$isCaretHost(node)) {
    return false;
  }
  let current: LexicalNode | null = node;
  while (current && current.getKey() !== para.getKey()) {
    if (current.getNextSibling()) return false;
    current = current.getParent();
  }
  return true;
}

/**
 * True when the node immediately before/after a collapsed caret is a verse marker.
 *
 * @param selection - The current selection; only a collapsed RangeSelection can be adjacent.
 * @param direction - `"backward"` checks the node before the caret; `"forward"` the node after.
 * @returns Whether a verse marker sits immediately in that direction.
 */
export function $caretAdjacentToVerseMarker(
  selection: BaseSelection,
  direction: "backward" | "forward",
): boolean {
  return !!$adjacentVerseMarker(selection, direction);
}

/**
 * The verse marker immediately before/after a collapsed caret, or undefined.
 * Node-returning sibling of `$caretAdjacentToVerseMarker`.
 *
 * A caret anywhere in a bare caret host (transientCaretHost.ts) is next to both of the host's
 * neighbors: the host holds only a zero-width placeholder, so both of its offsets are the same
 * screen position, and stepping over the placeholder would delete the host instead of reaching
 * the verse.
 *
 * @param selection - The current selection; only a collapsed RangeSelection can be adjacent.
 * @param direction - `"backward"` looks before the caret; `"forward"` looks after it.
 * @returns The adjacent verse marker node, or undefined when none is adjacent.
 */
export function $adjacentVerseMarker(
  selection: BaseSelection,
  direction: "backward" | "forward",
): SomeVerseNode | undefined {
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return undefined;
  const { anchor } = selection;
  const node = anchor.getNode();
  if (anchor.type === "element" && $isElementNode(node)) {
    const children = node.getChildren();
    const idx = direction === "backward" ? anchor.offset - 1 : anchor.offset;
    if (idx < 0) return undefined;
    const candidate = children[idx];
    if (!$isSomeVerseNode(candidate)) return undefined;
    // A verse an annotation cut into pieces is named by its first piece. A point between two of
    // its pieces is inside it, not beside it.
    const edge = direction === "backward" ? $lastPiece(candidate) : $pieceHead(candidate);
    return edge.is(candidate) ? $pieceHead(candidate) : undefined;
  }
  // A caret in a carrier cut into pieces is at its edge only at the edge of the whole carrier.
  const offset = $logicalOffset(node, anchor.offset);
  const isInHost = $isCaretHost(node);
  if (direction === "backward") {
    if (offset !== 0 && !isInHost) return undefined;
    const prev = $logicalPreviousSibling(node);
    return $isSomeVerseNode(prev) ? prev : undefined;
  }
  if (offset !== $logicalText(node).length && !isInHost) return undefined;
  const next = $logicalNextSibling(node);
  return $isSomeVerseNode(next) ? $pieceHead(next) : undefined;
}

/** True when the paragraph holding the caret has a preceding block sibling. */
function $hasNeighborBlock(selection: BaseSelection, direction: "backward" | "forward"): boolean {
  if (!$isRangeSelection(selection)) return false;
  const para = $getParaAncestor(selection.anchor.getNode());
  if (!para) return false;
  return !!(direction === "backward" ? para.getPreviousSibling() : para.getNextSibling());
}

/**
 * Rule 1 (all input vectors): block when the given selection spans a block boundary or
 * touches a verse marker. Used by paste/cut/drop/IME guards.
 *
 * Read-only: safe in any read — `editor.getEditorState().read()`, an `editor.update()`, or a
 * command handler.
 */
export function $shouldBlockSelectionReplacement(selection: BaseSelection): boolean {
  return $selectionContainsVerseMarker(selection) || $selectionSpansBlockBoundary(selection);
}

/**
 * Full keyboard decision: combines Rule 1 with collapsed-caret structural rules.
 *
 * Read-only: safe in any read — `editor.getEditorState().read()`, an `editor.update()`, or a
 * command handler. `selection` need not be the current one: a word or line delete's measured extent
 * is judged by it before anything is removed.
 *
 * @param selection - The selection to evaluate.
 * @param intent - The structural edit the keystroke would cause (see {@link keyDownToIntent}).
 * @returns Whether the edit should be blocked in a structure-protected document.
 */
export function $shouldBlockStructuralEdit(selection: BaseSelection, intent: EditIntent): boolean {
  if ($selectionContainsVerseMarker(selection) || $selectionSpansBlockBoundary(selection)) {
    return true;
  }
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
  switch (intent) {
    case "insertParagraph":
      return true;
    case "deleteBackward":
      // With no previous block there is nothing to merge into, but a gutter glyph would still be
      // deleted (and restored at once, leaving an empty undo step) — so refuse that start too.
      return (
        !!$getGutterParaWithCaretAtStart(selection) ||
        ($caretAtParaStart(selection) && $hasNeighborBlock(selection, "backward")) ||
        $caretAdjacentToVerseMarker(selection, "backward")
      );
    case "deleteForward": {
      // In front of a line's gutter glyph a forward delete runs from just past it
      // ({@link $moveCaretPastGutterGlyph}), so it is judged from there — and refused outright when
      // nothing past the glyph is text it may start into.
      const para = $paraWithCaretInFrontOfGlyph(selection);
      if (para && $isDisplayOnlyPastGlyph(para)) return true;
      const from = selection.clone();
      $moveCaretPastGutterGlyph(from);
      return (
        ($caretAtParaEnd(from) && $hasNeighborBlock(from, "forward")) ||
        $caretAdjacentToVerseMarker(from, "forward")
      );
    }
    case "insertText":
      return false;
  }
}

/**
 * Whether protected structure refuses a word or line delete that would remove `extent`, the range
 * its extension reaches: one that crosses a block or touches a verse ({@link
 * $shouldBlockSelectionReplacement}), or one that ends partway into an opaque construct such as a
 * figure's caption. `StructureKeyboardPlugin` and `HiddenContentDeleteGuardPlugin` both judge such a
 * delete by this, so they agree.
 *
 * Read-only: safe in any read — `editor.getEditorState().read()`, an `editor.update()`, or a
 * command handler. `extent` need not be the current selection.
 */
export function $shouldRefuseExtendedDelete(extent: RangeSelection): boolean {
  return $rangeReachesIntoOpaqueBlock(extent) || $shouldBlockSelectionReplacement(extent);
}

/**
 * The marker/section a delete keystroke would remove at a structural boundary, or undefined
 * when there is nothing it can remove there: ordinary editing, or a boundary
 * {@link $isUnmergeableParaStart} refuses. Follows `$shouldBlockStructuralEdit`'s merge and verse
 * conditions, but resolves the target node instead of returning a boolean; its gutter-glyph
 * refusals (the first block's glyph, a forward delete in front of one) have no target to arm, so
 * they have no counterpart here.
 *
 * Backward: the adjacent verse, else an empty paragraph right before the current one
 * ({@link $getEmptyParaBefore}), else the current paragraph (when {@link $canDeletePara} allows it).
 * Forward: the adjacent verse, else the current paragraph when it is empty with a paragraph after
 * it or alone in its chapter, else the NEXT paragraph (when a next block exists) — the block whose
 * marker the merge removes.
 * A selected gutter marker (either direction): its paragraph, when {@link $canDeletePara} allows
 * it.
 */
export function $structuralDeleteTarget(
  selection: BaseSelection,
  intent: EditIntent,
): DeleteTarget | undefined {
  const markerPara = $getSelectedParaMarkerPara(selection);
  if (markerPara) {
    return $canDeletePara(markerPara) ? { kind: "para", node: markerPara } : undefined;
  }
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return undefined;
  if (intent === "deleteBackward") {
    const verse = $adjacentVerseMarker(selection, "backward");
    if (verse) return { kind: "verse", node: verse };
    if ($caretAtParaStart(selection)) {
      const para = $getParaAncestor(selection.anchor.getNode());
      if (!$isSomeParaNode(para)) return undefined;
      // An empty paragraph before goes itself, rather than taking this one's text under its marker.
      const emptyBefore = $getEmptyParaBefore(para);
      if (emptyBefore) return { kind: "para", node: emptyBefore };
      if ($canDeletePara(para)) return { kind: "para", node: para };
    }
    return undefined;
  }
  if (intent === "deleteForward") {
    const verse = $adjacentVerseMarker(selection, "forward");
    if (verse) return { kind: "verse", node: verse };
    if ($caretAtParaEnd(selection)) {
      const para = $getParaAncestor(selection.anchor.getNode());
      // An empty paragraph goes itself, rather than taking the next one's text under its marker.
      if (
        $isSomeParaNode(para) &&
        ($canRemoveEmptyPara(para) || $canBlankEmptyParaAloneInChapter(para))
      )
        return { kind: "para", node: para };
      const next = $hasNeighborBlock(selection, "forward") ? para?.getNextSibling() : undefined;
      if ($isSomeParaNode(next)) return { kind: "para", node: next };
    }
    return undefined;
  }
  return undefined;
}

/**
 * True when a collapsed caret sits at the start of a paragraph that has a block before it, but that
 * no paragraph delete may act on ({@link $canDeletePara}) — a paragraph with text right after a
 * chapter marker, say. A Backspace there has nothing it may remove, and left to the native delete
 * it would remove that block, so it must be refused.
 *
 * Read-only: safe in any read or update.
 */
export function $isUnmergeableParaStart(selection: BaseSelection): boolean {
  if (!$caretAtParaStart(selection) || !$hasNeighborBlock(selection, "backward")) return false;
  if (!$isRangeSelection(selection)) return false;
  const para = $getParaAncestor(selection.anchor.getNode());
  return !$isSomeParaNode(para) || !$canDeletePara(para);
}

/**
 * True when a collapsed caret sits at the end of a block whose next block is neither a paragraph
 * nor a chapter: a sidebar, say. A Delete there has no paragraph to merge up ({@link
 * $structuralDeleteTarget}), and left to the native delete it would pull that block's first
 * paragraph out of it, so it must be refused. A chapter is {@link $isCaretBesideChapterGlyph}'s to
 * judge. A caret in front of a line's gutter glyph is judged from just past it, where a forward
 * delete would run from.
 *
 * Read-only: safe in any read or update.
 */
export function $isUnmergeableParaEnd(selection: BaseSelection): boolean {
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
  const from = selection.clone();
  $moveCaretPastGutterGlyph(from);
  if (!$caretAtParaEnd(from)) return false;
  const next = $getParaAncestor(from.anchor.getNode())?.getNextSibling();
  return !!next && !$isSomeParaNode(next) && !$isSomeChapterNode(next);
}

/**
 * True when a collapsed caret sits at a block's edge with an atomic chapter glyph right past it, in
 * the views that hide markers: at the block's content start for a Backspace, at its end for a
 * Delete. A guarded delete from there may act on a paragraph ({@link $structuralDeleteTarget}), but
 * never on the chapter, which left to the native delete it would remove. Standard view's chapter
 * line is editable marker text, not a glyph, so this never answers true there. A caret in front of a
 * line's gutter glyph is judged from just past it, where a forward delete would run from.
 *
 * Read-only: safe in any read or update.
 */
export function $isCaretBesideChapterGlyph(
  selection: BaseSelection,
  intent: DeleteIntent,
): boolean {
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
  if (intent === "deleteBackward") {
    if (!$caretAtParaStart(selection)) return false;
    const para = $getParaAncestor(selection.anchor.getNode());
    return $isImmutableChapterNode(para?.getPreviousSibling());
  }
  const from = selection.clone();
  $moveCaretPastGutterGlyph(from);
  if (!$caretAtParaEnd(from)) return false;
  return $isImmutableChapterNode($getParaAncestor(from.anchor.getNode())?.getNextSibling());
}

/** True when the live selection still encodes the armed target. */
export function $isArmedSelection(selection: BaseSelection | null, armed: ArmedDelete): boolean {
  if (!selection) return false;
  if (armed.kind === "verse") {
    return $isNodeSelection(selection) && selection.has(armed.key);
  }
  if (armed.kind === "selection") {
    return (
      $isRangeSelection(selection) && !selection.isCollapsed() && $isAtSnapshot(selection, armed)
    );
  }
  // A paragraph armed on its gutter marker stays armed while that marker stays selected; one armed
  // from a caret, while the caret stays where it was. Selecting the marker of a paragraph armed
  // from a caret (an arrow key reaching it) is a move, which ends that arm.
  if (!armed.anchor && $getSelectedParaMarkerPara(selection)?.getKey() === armed.key) return true;
  return $isRangeSelection(selection) && $isAtSnapshot(selection, armed);
}

/** True when `selection` has exactly the endpoints `armed` recorded. */
function $isAtSnapshot(selection: RangeSelection, armed: ArmedDelete): boolean {
  if (!armed.anchor || !armed.focus) return false;
  return isSamePoint(selection.anchor, armed.anchor) && isSamePoint(selection.focus, armed.focus);
}

/**
 * True when `para` has nothing but its own marker prefix (a gutter marker, say), or nothing.
 *
 * Read-only: safe in any read or update.
 */
export function $isParaEmpty(para: SomeParaNode): boolean {
  return para
    .getChildren()
    .every(
      (child) =>
        $isGutterMarkerNode(child) ||
        $isSynthesizedMarkerNode(child) ||
        $isMarkerTrailingSeparator(child),
    );
}

/**
 * What the second press of an armed paragraph delete will do to `para`, the paragraph it removes
 * ({@link $structuralDeleteTarget}): remove it when it is empty, else join it to the paragraph
 * before (a Backspace, or a selected gutter marker) or pull it up into the current one (a Delete).
 *
 * Read-only: safe in any read or update.
 */
export function $paraDeleteEffect(para: SomeParaNode, intent: DeleteIntent): ParaDeleteEffect {
  if ($isParaEmpty(para)) return "removeEmptyPara";
  return intent === "deleteForward" ? "joinNextPara" : "joinPreviousPara";
}

/**
 * The direction an armed paragraph delete acts on `para` in, which {@link $deletePara} takes. It
 * acts forward, so an empty `para` goes and the caret moves to the paragraph after it, when that is
 * where the caret already is: a Delete with the caret inside `para`, or a Backspace from the start
 * of the paragraph after it. Otherwise it acts backward, joining `para` to the one before: a
 * selected gutter marker, whichever key was pressed, a Backspace from `para`'s own start, and a
 * Delete at the end of the paragraph before `para`, which leaves the caret at the end of its own
 * paragraph.
 *
 * Read-only: safe in any read or update.
 */
export function $paraDeleteIntent(
  selection: BaseSelection,
  para: SomeParaNode,
  intent: DeleteIntent,
): DeleteIntent {
  if (!$isRangeSelection(selection) || $getSelectedParaMarkerPara(selection))
    return "deleteBackward";
  const caretPara = $getParaAncestor(selection.focus.getNode());
  const caretParaAfterDelete = intent === "deleteForward" ? para : para.getNextSibling();
  return caretParaAfterDelete?.is(caretPara) ? "deleteForward" : "deleteBackward";
}

/** Collapses the caret to the end of `node` (end of its text for a TextNode). */
export function $placeCaretAtEnd(node: LexicalNode): void {
  if ($isTextNode(node)) {
    const size = node.getTextContentSize();
    node.select(size, size);
  } else if ($isElementNode(node)) {
    node.selectEnd();
  } else {
    node.selectNext(0, 0);
  }
}

/**
 * True when `para` has something right before it to merge into: a paragraph, or the `\id` line —
 * the only case {@link $mergeParaIntoPrevious} acts on.
 *
 * Read-only: safe in any read or update.
 */
export function $canMergeIntoPrevious(para: SomeParaNode): boolean {
  return $isParaLikeNode(para.getPreviousSibling());
}

/**
 * True when `para` can be removed outright rather than merged: it is empty, so removing it loses
 * nothing, and it has a paragraph after it to take the caret. Never in Standard view, where the
 * marker is editable text and deleting it is a marker edit. {@link $structuralDeleteTarget},
 * which picks what to arm, and {@link $deletePara}, which carries it out, both judge removal by
 * this, so they cannot disagree.
 *
 * Read-only: safe in any read or update.
 */
function $canRemoveEmptyPara(para: SomeParaNode): boolean {
  return (
    !$isMarkerNode(para.getFirstChild()) &&
    $isParaEmpty(para) &&
    $isParaLikeNode(para.getNextSibling())
  );
}

/**
 * True when `para` is removable ({@link $canRemoveEmptyPara}) and sits right after a chapter. It
 * has nothing before it to merge into, but removing it loses nothing. Alone in its chapter it is
 * blanked instead ({@link $canBlankEmptyParaAloneInChapter}), so the chapter keeps a line to type
 * in.
 *
 * Read-only: safe in any read or update.
 */
function $canRemoveEmptyParaAfterChapter(para: SomeParaNode): boolean {
  return $canRemoveEmptyPara(para) && $isSomeChapterNode(para.getPreviousSibling());
}

/**
 * True when `para` is an empty paragraph alone in its chapter: a chapter right before it, and the
 * next chapter or the end of the book right after. Deleting its marker leaves a blank line with no
 * marker in its place ({@link $deletePara}), where the user picks a marker. A line already without
 * one has no marker left to delete. Never in Standard view, where the marker is editable text.
 *
 * Read-only: safe in any read or update.
 */
function $canBlankEmptyParaAloneInChapter(para: SomeParaNode): boolean {
  const next = para.getNextSibling();
  return (
    $isParaNode(para) &&
    !$isMarkerNode(para.getFirstChild()) &&
    $isParaEmpty(para) &&
    $isSomeChapterNode(para.getPreviousSibling()) &&
    (!next || $isSomeChapterNode(next))
  );
}

/**
 * True when a paragraph delete can act on `para`: merging it into the block before it
 * ({@link $canMergeIntoPrevious}), or, when it is an empty paragraph right after a chapter,
 * removing it ({@link $canRemoveEmptyParaAfterChapter}) or blanking it
 * ({@link $canBlankEmptyParaAloneInChapter}).
 *
 * Read-only: safe in any read or update.
 */
export function $canDeletePara(para: SomeParaNode): boolean {
  return (
    $canMergeIntoPrevious(para) ||
    $canRemoveEmptyParaAfterChapter(para) ||
    $canBlankEmptyParaAloneInChapter(para)
  );
}

/**
 * The empty paragraph right before `para`, which a Backspace at `para`'s start removes rather than
 * merging `para`'s text into it under its marker; undefined when there is none.
 *
 * Read-only: safe in any read or update.
 */
export function $getEmptyParaBefore(para: SomeParaNode): SomeParaNode | undefined {
  const prev = para.getPreviousSibling();
  return $isSomeParaNode(prev) && $canRemoveEmptyPara(prev) ? prev : undefined;
}

/**
 * Whether a collapsed caret rests in `block` where a caret is drawn: anywhere in it but in front of
 * a gutter paragraph's glyph or within the glyph, where none is.
 */
function $isCaretShownIn(block: ElementNode): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
  const { focus } = selection;
  const node = focus.getNode();
  const glyph = block.getFirstChild();
  if (!$isGutterMarkerNode(glyph)) return node.is(block) || block.isParentOf(node);
  if (node.is(block)) return focus.offset > 0;
  return block.isParentOf(node) && !node.is(glyph);
}

/**
 * Performs a paragraph delete on `para`. An empty paragraph alone in its chapter becomes a blank
 * line with no marker, with the caret in it. Any other empty paragraph is removed outright, and the
 * caret goes to the start of the paragraph after it, when a Delete removes it or there is nothing
 * before it to merge into (a chapter); a caret already in that paragraph, where one is drawn,
 * stays where it is. Otherwise `para` merges into the block before it
 * ({@link $mergeParaIntoPrevious}), a no-op when that cannot be done.
 *
 * Mutating: call inside `editor.update()` (dispatched from StructureKeyboardPlugin.tsx and
 * ParaMarkerSelectionPlugin.tsx).
 *
 * @param para - The paragraph the delete removes.
 * @param intent - The key that removes it. Defaults to a Backspace.
 */
export function $deletePara(para: SomeParaNode, intent: DeleteIntent = "deleteBackward"): void {
  if ($canBlankEmptyParaAloneInChapter(para)) {
    // Its children are only its marker's glyphs, so none come along.
    const blank = $createImpliedParaNode();
    para.replace(blank);
    blank.select(0, 0);
    return;
  }
  if ($canRemoveEmptyPara(para) && (intent === "deleteForward" || !$canMergeIntoPrevious(para))) {
    const next = para.getNextSibling();
    para.remove();
    // Always a paragraph, by `$canRemoveEmptyPara`; the check only narrows its type. A Backspace
    // from `next`'s start leaves a caret already past its glyph where it was: at the stop before a
    // leading verse number, the content start is past the number.
    if ($isParaLikeNode(next) && !$isCaretShownIn(next)) $placeCaretAtParaContentStart(next);
    return;
  }
  $mergeParaIntoPrevious(para);
}

/**
 * Merge-into-previous semantics for a paragraph delete: move `para`'s children into its
 * previous sibling (which keeps ITS marker), remove `para` (dropping its marker), and place the
 * caret at the junction. Text is never lost. A paragraph merges into a paragraph
 * (ParaNode/ImpliedParaNode either way) or into the `\id` line's BookNode — mirroring
 * markerEditDeletion.utils.ts's marker-deletion merge, which already treats the two the same
 * way, since the line is content like any paragraph's; any other previous sibling is a no-op
 * (see {@link $canMergeIntoPrevious}).
 *
 * Mutating: call inside `editor.update()` (dispatched through {@link $deletePara}).
 *
 * @param para - The paragraph whose marker is being removed by merging it into its predecessor.
 */
export function $mergeParaIntoPrevious(para: SomeParaNode): void {
  const prev = para.getPreviousSibling();
  if (!$isParaLikeNode(prev)) return;
  const junction = prev.getLastChild();
  const leadingPrefix = para.getFirstChild();
  const dropsLeadingPrefix = $isSynthesizedMarkerNode(leadingPrefix);
  // A trailing marker separator has no meaning once it is no longer the last thing before a
  // dissolving paragraph's own (now-removed) marker — markerEditDeletion.utils.ts drops the same
  // orphaned separator for the identical reason. Unlike that transform, this merge runs directly
  // off the keystroke with no prior pass to remove the marker text first, so `para`'s own leading
  // prefix glyph (markerMode "editable"'s MarkerNode, or the "visible" mode's marker-typed
  // ImmutableTypedTextNode) is still its first child here; moving it into `prev` would fuse it
  // onto `prev`'s trailing text as a literal marker byte (e.g. `first\qsecond`), so it is dropped
  // along with the separator instead of moved. So is a transient caret host the caret was in (the
  // stop before the paragraph's leading verse number): it stood for a position in a paragraph that
  // is going, and carried over it would outlive the caret in the paragraph it joins.
  // Lexical's history folds an update whose only dirty leaf is a text that kept its text into the
  // step before, even one tagged `history-push`. Removing an empty paragraph touches only the text
  // the caret lands in, so the leaves that go with the paragraph are marked too, and Undo takes the
  // removal back on its own.
  for (const child of para.getChildren()) if (!$isElementNode(child)) child.markDirty();
  const moved = para.getChildren().filter(
    (child) =>
      !$isMarkerTrailingSeparator(child) &&
      // Every piece of a prefix glyph an annotation cut into pieces.
      !(dropsLeadingPrefix && $pieceHead(child).is(leadingPrefix)) &&
      !$isCaretHost(child),
  );
  prev.append(...moved);
  para.remove();
  // The caret lands where the two paragraphs joined, not at the end.
  $placeCaretAfterParaChild(prev, junction);
}

/**
 * Collapses the caret just past `child` of `para`: the end of its text when it is a text node, or
 * the boundary after it otherwise — never inside it, so never inside a collapsed note's hidden
 * body. With no `child`, or only the paragraph's marker (a gutter glyph, or Standard view's editable
 * marker and its separator), the paragraph has no content before that point, and the caret goes to
 * its content start: never into the marker, where the next keystroke would rename it. An annotation
 * mark is read through: after a mark that ends in text, the caret goes to the end of that text, as
 * it would with no mark.
 *
 * Mutating: call inside `editor.update()`.
 *
 * @param para - The paragraph to place the caret in.
 * @param child - The child of `para` the caret follows.
 */
export function $placeCaretAfterParaChild(para: ParaLikeNode, child: LexicalNode | null): void {
  if (!child || $isSynthesizedMarkerNode(child) || $isMarkerTrailingSeparator(child)) {
    $placeCaretAtParaContentStart(para);
    return;
  }
  const last = $isTypedMarkNode(child)
    ? $nodeBeforeBoundaryThroughMarks(para, child.getIndexWithinParent() + 1)
    : child;
  if ($isTextNode(last)) $placeCaretAtEnd($lastPiece(last));
  else $placeCaretAtBoundary(para, child.getIndexWithinParent() + 1);
}

/**
 * Flattens one pasted/dropped node for a structure-protected document: verse markers and book and
 * chapter lines vanish ({@link $isBookOrChapterLine}: the document has its own, text and all),
 * paragraph wrappers are removed but their children kept, and all other (inline) nodes pass through
 * unchanged.
 */
function $flattenForProtectedStructure(node: LexicalNode): LexicalNode[] {
  if ($isSomeVerseNode(node) || $isBookOrChapterLine(node)) return [];
  if ($isSomeParaNode(node)) return node.getChildren().flatMap($flattenForProtectedStructure);
  return [node];
}

/**
 * Sanitizes a flat array of pasted/dropped nodes for a structure-protected document by
 * stripping structural markers (paragraph breaks, verse markers, book and chapter lines) while
 * preserving text, inline character formatting, and notes. A removed top-level paragraph
 * boundary is replaced with a single space so words from adjacent paragraphs do not fuse;
 * nested paragraphs are flattened without inserting a separator.
 *
 * @param nodes - The top-level nodes produced from the payload (e.g. via `$generateNodesFromDOM`).
 * @returns A new flat array of inline nodes safe to insert without altering document structure.
 */
export function $sanitizeNodesForProtectedStructure(nodes: LexicalNode[]): LexicalNode[] {
  const result: LexicalNode[] = [];
  for (const node of nodes) {
    const flattened = $flattenForProtectedStructure(node);
    if (flattened.length === 0) continue;
    if ($isSomeParaNode(node) && result.length > 0) {
      const separator = $createTextNode(" ");
      PARAGRAPH_SEPARATORS.add(separator);
      result.push(separator);
    }
    result.push(...flattened);
  }
  return result;
}

/**
 * The spaces {@link $sanitizeNodesForProtectedStructure} puts between pasted paragraphs. Each is
 * made, judged and inserted in the one update that sanitizes its paste, so the node is the same
 * object throughout.
 */
const PARAGRAPH_SEPARATORS = new WeakSet<LexicalNode>();

/** Whether `node` holds a leaf other than a paragraph separator. */
function $holdsContent(node: LexicalNode): boolean {
  return $isElementNode(node)
    ? node.getChildren().some($holdsContent)
    : !PARAGRAPH_SEPARATORS.has(node);
}

/**
 * Whether inserting `nodes`, as {@link $sanitizeNodesForProtectedStructure} left them, would put
 * nothing into the document but the spaces it put between paragraphs: once a filter has emptied
 * every pasted paragraph (one holding only `\`, say), those spaces separate nothing, so the paste
 * inserts nothing, as it does where structure is not protected.
 *
 * Read-only: safe inside `editor.getEditorState().read()`, an `editor.update()`, or a command
 * handler.
 */
export function $insertsOnlyParagraphSeparators(nodes: LexicalNode[]): boolean {
  return !nodes.some($holdsContent);
}

/**
 * Prepares an insertion that may put a block (a sidebar) inside the paragraph at `selection`'s
 * start. Lexical splits the paragraph around the block and leaves the text that follows it in a
 * paragraph with no marker, which would be saved as part of the block before it.
 *
 * Read-only itself; the returned function mutates: call both inside one `editor.update()`.
 *
 * @returns A function to call after the insertion, which gives that text the split paragraph's
 *   marker.
 */
export function $looseParaMarker(selection: RangeSelection): () => void {
  const start = selection.isBackward() ? selection.focus : selection.anchor;
  const end = selection.isBackward() ? selection.anchor : selection.focus;
  const para = $findMatchingParent(start.getNode(), $isParaNode);
  const following = end.getNode().getTopLevelElement()?.getNextSibling() ?? null;
  return () => {
    if (!para?.isAttached()) return;
    let block = para.getNextSibling();
    while (block && !block.is(following)) {
      const next = block.getNextSibling();
      if ($isImpliedParaNode(block)) block.replace($createParaNode(para.getMarker()), true);
      block = next;
    }
  };
}
