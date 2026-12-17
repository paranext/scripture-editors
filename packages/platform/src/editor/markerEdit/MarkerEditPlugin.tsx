import {
  $isSelectionInParagraphCharStack,
  $removeCharFormattingFromSelection,
  $splitParagraphAtCharStack,
} from "./charFormatting.utils";
import {
  $armCollapsedParaDeletion,
  $armWholeParaDeletion,
  $charNodeDeletionTransform,
  $deleteLastOpenerGlyphCharForward,
  $noteDeletionTransform,
  $paraMarkerDeletionTransform,
  $restoreDefaultParaTransform,
  $prepareReplaceSelection,
  $removeRangePastedOver,
  $replaceRangeWithPastedProse,
  $removeGlyphRangeTypedOver,
} from "./markerEditDeletion.utils";
import { $pasteOnChapterLine, $splitOnChapterLine } from "./chapterLine.utils";
import {
  $adoptDomCaretInExpandedNote,
  $handleEnterInNote,
  $handlePasteLinesInNote,
} from "./markerEditNote.utils";
import {
  $chapterNodeTransform,
  $exceptKeysAround,
  $markerNodeTransform,
  $restoreRemovedNoteCaller,
  $keepProtectedNoteCloser,
  $resolvePendingMarkers,
  $unmatchedNodeTransform,
  $verseNodeTransform,
  MarkerEditContext,
  SettleReason,
} from "./markerEditTier1.utils";
import { $rependPendShapedNodes, $textNodeTier2Transform } from "./markerEditTier2Trigger.utils";
import {
  $displayWhitespaceTransform,
  $handleCopyForStandardView,
  $copyWithoutAnnotations,
  $handlePasteForStandardView,
  registerTypedNbspSpelling,
  $handleDropForStandardView,
  $setStandardViewDragData,
  getDataTransferPayload,
  normalizePastedNbsp,
  stripPastedBlockMarkers,
  getPastePayload,
} from "./whitespaceDisplay.plugin.utils";
import { registerNbspStandInFont } from "./nbspStandInFont";
import { LINE_BREAK_IN_TEXT, withNewlineLineBreaks } from "../lineBreakText.utils";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { mergeRegister } from "@lexical/utils";
import {
  $addUpdateTag,
  $getNodeByKey,
  $hasUpdateTag,
  $getSelection,
  $getState,
  $isRangeSelection,
  $isTextNode,
  BLUR_COMMAND,
  CLICK_COMMAND,
  FOCUS_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_HIGH,
  COMMAND_PRIORITY_LOW,
  COMMAND_PRIORITY_NORMAL,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  DRAGSTART_COMMAND,
  COPY_COMMAND,
  createCommand,
  CUT_COMMAND,
  DELETE_CHARACTER_COMMAND,
  EditorState,
  HISTORIC_TAG,
  HISTORY_MERGE_TAG,
  INSERT_PARAGRAPH_COMMAND,
  KEY_DOWN_COMMAND,
  KEY_ENTER_COMMAND,
  PASTE_COMMAND,
  PASTE_TAG,
  PasteCommandType,
  SELECTION_CHANGE_COMMAND,
  SELECTION_INSERT_CLIPBOARD_NODES_COMMAND,
  SKIP_DOM_SELECTION_TAG,
  LexicalCommand,
  LexicalEditor,
  LexicalNode,
  NodeKey,
  NodeMutation,
  RangeSelection,
  TextNode,
} from "lexical";
import { useEffect, useRef } from "react";
import {
  $caretHoldsRunSite,
  $isAttributeRunNode,
  $isMilestoneNode,
  $isChapterNode,
  $isNoteNode,
  $isSelectionInMarkerNode,
  $isVerseNode,
  $milestoneAttributeRunPieces,
  $ownerOfRunPiece,
  $syncAndPendDisplayRun,
  AttributeRunNode,
  ANNOTATION_CHANGE_TAG,
  ChapterNode,
  CharNode,
  APP_PLACED_CARET_COMMAND,
  CURSOR_CHANGE_TAG,
  displayRunDescriptor,
  DisplayRunOwnerRef,
  ensurePendedDisplayOwnersCurrent,
  getApplyingUpdateSource,
  getMarker as bundledGetMarker,
  ImmutableTypedTextNode,
  ImmutableUnmatchedNode,
  ImpliedParaNode,
  LoggerBasic,
  MARKER_SETTLE_TAG,
  MarkerLookup,
  MarkerNode,
  MilestoneNode,
  NoteNode,
  PARA_MARKER_DEFAULT,
  ParaNode,
  registerNbspDisplaySpelling,
  registerPendedDisplayOwners,
  textTypeState,
  VerseNode,
  $deferToPieceHead,
  $isPieceContinuation,
  $pieceHead,
  $caretPlaceThroughMarks,
  $isMarkerNode,
  $removeRangeHeldByMarks,
  $restCaretThroughMarks,
  $runDiverges,
} from "shared";
import {
  $selectionReachesIntoOpaqueBlock,
  $isPlainProse,
  $shouldBlockSelectionReplacement,
  $shouldBlockStructuralEdit,
  EditIntent,
  editorHoldsDomFocus,
  getNbspSpelling,
  hasStandardViewWhitespace,
  keyDownToIntent,
  plainTextTransfer,
  releaseTagsAfterNextCommit,
  StructureProtectionMode,
  stripPastedChapterAndBookId,
  ViewOptions,
} from "shared-react";

/**
 * The command behind the public `EditorRef.commitPendingMarkerEdits()` method — `Editor.tsx`
 * dispatches it when a host calls that method. Resolving a pending marker re-tokenizes its
 * edited text into finished structure; this command resolves every pending marker so the
 * serialized USJ matches what is on screen. Without it, a marker the user renamed but walked
 * away from mid-edit stays pending forever and serializes its OLD text.
 *
 * The resolve-everything rule has two carve-outs:
 *
 * - While the app-placed-caret suppression window is armed (a programmatic scrRef caret move —
 *   the "yank" — or an undo/redo restore), the ENTIRE pending set stays pending: nothing
 *   resolves. A forced commit during the window carries no user intent over the restored
 *   content — the host's debounced pre-save commit fires ~700ms after an undo, and resolving
 *   then would re-settle the explicitly-undone literal with no user input. Pending literals
 *   serialize as literal bytes, which ParatextData parses, so the save stays correct; the
 *   user's next in-editor gesture (click/keystroke) releases the window and settling resumes.
 * - Outside the window, the one exception is the node under the live caret — kept pending only
 *   while the editor holds DOM focus (a mid-typing pause must not settle under the user); an
 *   abandoned (blurred) edit settles fully.
 *
 * The caller's own obligations (e.g. do not call while a marker palette is open) are documented
 * on `EditorRef.commitPendingMarkerEdits`.
 */
export const COMMIT_PENDING_MARKERS_COMMAND: LexicalCommand<void> = createCommand(
  "COMMIT_PENDING_MARKERS_COMMAND",
);

/**
 * Suspends or resumes the three settle clocks a host did not ask for — the idle debounce, the
 * blur settle and the caret-departure settle. Resuming settles what the suspension held,
 * except the node under the caret. Dispatched by `EditorRef.setMarkerSettleSuspended`.
 */
export const SET_MARKER_SETTLE_SUSPENDED_COMMAND: LexicalCommand<boolean> = createCommand(
  "SET_MARKER_SETTLE_SUSPENDED_COMMAND",
);

/**
 * A paste of `text` alone, as plain text: what typed text holding a line break goes in as in
 * Standard view. Read as every paste claim reads one, through `clipboardData`.
 */
function plainTextPaste(text: string): ClipboardEvent {
  return {
    clipboardData: plainTextTransfer(text),
    preventDefault: () => undefined,
  } as unknown as ClipboardEvent;
}

/**
 * Runs `settle` inside the surrounding commit and marks that commit as a settle: it merges into
 * the current history entry, and it still reports itself to USJ-change consumers.
 *
 * A SETTLE IS NEVER ITS OWN UNDO ENTRY. Undo undoes what the USER did — a typed character, a
 * deletion — never a settle, so every settle joins the history entry of the edit that provoked it
 * and one Ctrl+Z takes the edit and its settle away together, landing on the content the user had
 * before that edit.
 *
 * Two things this replaces, both worth keeping in view. Only a settle that changed NOTHING used to
 * merge: a resolve pass that merely refused (a re-pended degradation literal after an undo, a
 * canonical attribute run) changes nothing visible, yet each refused rebuild probe still creates
 * parse orphans that count as dirty leaves — untagged, that commit pushes an undo entry restoring
 * an identical-looking document (one dead Ctrl+Z press) and wipes the redo stack. Still true, and
 * subsumed here. A settle that DID change something kept its own entry so undo could restore the
 * pre-settle literal bytes; that argument is weaker now that openers and closers are editable in
 * place, since a mistyped marker is corrected directly rather than by undoing back to a literal.
 * Weaker, not gone — the literal form is still the only way to edit some shapes as raw bytes, and
 * accepting that cost is a deliberate trade for an undo stack holding only user actions.
 *
 * The second tag is not decoration: the merge tag alone reads as "nothing to report" to
 * USJ-change consumers, and `DeltaOnChangePlugin` skips merge-tagged commits. Without it the
 * settled bytes would never refresh the cached USJ or reach the host as a delta, and the document
 * on screen would diverge from the document saved.
 *
 * Mutating: call inside `editor.update()`, and ONLY where the update carries nothing but the
 * settle — the tag merges the whole commit, so an update that also carries a user edit (the
 * Enter path) must call the resolve directly instead.
 */
function $settleWithoutOwnUndoEntry<T>(settle: () => T): T {
  const settled = settle();
  $addUpdateTag(HISTORY_MERGE_TAG);
  $addUpdateTag(MARKER_SETTLE_TAG);
  return settled;
}

/**
 * How many deferred settles may MUTATE back-to-back, with no user gesture between them, before the
 * engine stops settling and leaves the document pending.
 *
 * A healthy settle mutates once — the rebuild splices, the freshly built nodes re-arm the
 * transforms, and the follow-up resolve refuses at the fixed point. Chained scopes can legitimately
 * take a few more. Nothing legitimate approaches this bound, and reaching it means a scope is
 * rebuilding to a genuinely different structure every pass, which the fixed-point refusal cannot
 * stop by construction. This is the BACKSTOP, not a fix: it converts a frozen application into a
 * logged warning and an unsettled document, whose pending literals still serialize as bytes
 * ParatextData parses. Anything that trips it is a defect to find and remove.
 */
const MAX_SETTLE_CASCADE_DEPTH = 8;

/**
 * How long the editor must hold focus, with a suspension in force, before it concludes the host
 * will never resume and lifts the suspension itself.
 *
 * Long enough to outlast a legitimate mid-session focus: a host commit returns focus to the editor
 * to apply an edit, and a replacement surface retakes it within roughly 70-230ms. Short enough that
 * a genuinely stuck suspension heals while the user is still in the text that it froze.
 */
export const SUSPENSION_LIFT_DELAY_MS = 1000;

/**
 * How long the user must be IDLE — no keystroke, click, or other non-suppressed commit — before
 * the engine settles pending marker edits in place, INCLUDING the node the caret is parked in.
 * This is the second settle clock (Paratext 9's debounced-reformat delay); the caret-departure
 * clock (the deferred microtask resolve below) is the first, and by design never settles the
 * caret's own node. The DEFAULT only — hosts override it per instance via the
 * `markerSettleDelayMs` prop below (`EditorOptions.markerSettleDelayMs` on the public surface).
 * Exported for tests.
 */
export const IDLE_SETTLE_DELAY_MS = 1000;

/**
 * What the engine's passes found about the updates that started from each committed state: for
 * every top-level block a pass compared, its text in that state, and whether any compared block's
 * text has changed. Keyed by the state an update starts from, which the update listener receives
 * as `prevEditorState`, so the listener reads the passes' verdict without entering that state.
 */
const blockCheckByPreviousState = new WeakMap<
  EditorState,
  { textBefore: Map<NodeKey, string | undefined>; changed: boolean }
>();

/**
 * Whether the top-level block holding `node` reads a different text from the one it read in the
 * state the active update started from — the byte check of {@link $skipsEnginePass}. Reads only
 * that block, in both states, so an update costs what it touched, not the document (a host sets
 * annotations in bulk on load). A mark or a piece cut moves no byte between blocks, and the block's
 * text reads through both. Call inside an update.
 */
function $blockBytesChanged(editor: LexicalEditor, node: LexicalNode): boolean {
  const block = node.isAttached() ? node.getTopLevelElement() : null;
  if (!block) return false;
  const previous = editor.getEditorState();
  let check = blockCheckByPreviousState.get(previous);
  if (!check) {
    check = { textBefore: new Map(), changed: false };
    blockCheckByPreviousState.set(previous, check);
  }
  const key = block.getKey();
  let before = check.textBefore.get(key);
  if (!check.textBefore.has(key)) {
    before = previous.read(() => $getNodeByKey(key)?.getTextContent());
    check.textBefore.set(key, before);
  }
  const changed = block.getTextContent() !== (before ?? "");
  if (changed) check.changed = true;
  return changed;
}

/**
 * Whether a committed update that started from `previous` and carried `tags` only set or cleared
 * annotations: it carries an annotation tag and no pass of the engine found a byte changed. The tag
 * alone is not enough: Lexical runs an update requested inside another one in the same commit, with
 * the tags of both, so a keystroke batched with an annotation commits under the annotation's tag.
 * Every text edit dirties a node the engine's passes run on, and each pass compares that node's
 * block ({@link $blockBytesChanged}), so a commit no pass flagged changed no byte.
 */
function isAnnotationOnly(tags: ReadonlySet<string>, previous: EditorState): boolean {
  return tags.has(ANNOTATION_CHANGE_TAG) && !blockCheckByPreviousState.get(previous)?.changed;
}

/**
 * Whether the engine's pass over `node` sits out the active update: an IME composition still in
 * progress, or an update that only sets or clears annotations and leaves `node`'s block's bytes as
 * they were. An annotation edits no byte, but wrapping content in a mark splits its text node, and
 * cutting a display byte carrier into pieces inserts siblings — both dirty nodes, and their
 * neighbours, that nobody edited. A pass that read that dirtiness as an edit would pend bytes the
 * user never touched, and the next caret move would settle them. Call inside an update.
 */
function $skipsEnginePass(editor: LexicalEditor, node: LexicalNode): boolean {
  if (editor.isComposing()) return true;
  if (!$hasUpdateTag(ANNOTATION_CHANGE_TAG)) return false;
  return !$blockBytesChanged(editor, node);
}

/**
 * The key of the node the caret's live end is in, for the departure clocks: the head of a carrier
 * an annotation cuts into pieces, so moving between its pieces is no departure, and it names the
 * node the carrier's pend is recorded on. Read through marks ({@link $caretPlaceThroughMarks}): a
 * caret at the start of a node right after a mark is in the text node before the mark, as the
 * same caret with no mark there is.
 */
function $caretCarrierKey(selection: RangeSelection): NodeKey {
  return $pieceHead($caretPlaceThroughMarks(selection.focus).node).getKey();
}

/**
 * Sync and pend every run `node` owns (the shared `$syncAndPendDisplayRun` helper,
 * displayRunSync.utils.ts): the sync leaves a caret-held divergence alone, and the matching pend
 * lets caret departure settle it ($resolvePendingMarkers) — without it a run would silently
 * resurrect from the owner's still-set state on the next unrelated dirtying. A verse owns two
 * independent runs (`\va`, `\vp`) that must be driven in that order — `\vp`'s scan and insertion
 * anchor both depend on `\va`'s wrapper already being in place — and a milestone owns one.
 *
 * Shared by the VerseNode/MilestoneNode/NoteNode transforms and the MarkerNode/AttributeRunNode
 * re-drives below — both of the latter re-drive this off shared's `$ownerOfRunPiece`
 * (displayRunOwner.utils.ts): a verse's or milestone's run rides as the owner's FOLLOWING
 * SIBLINGS (a milestone is a DecoratorNode and a verse is itself a TextNode, so neither can hold
 * the run as children), and a note's `\cat` run rides as its CHILDREN after the caller — either
 * way, an edit that touches only a piece INSIDE the run — or a wrapper, or a glyph riding LOOSE —
 * dirties that piece/wrapper, not the owner, whose own transform would then never fire. Running
 * this off the dirtied piece gives a run-only edit the pend path it needs.
 *
 * A complete but still-LOOSE run (byte-correct, just not yet migrated into its `AttributeRunNode`
 * wrapper) pends too: the shared driver's `$runDiverges` counts the pending wrap migration itself
 * as a divergence, so `$caretHoldsRunSite` reports it caret-held and this pends it for the
 * departure settle to finish.
 */
function $syncAndPendOwner(
  node: VerseNode | MilestoneNode | NoteNode | ChapterNode,
  context: MarkerEditContext,
): void {
  const kinds = $isVerseNode(node)
    ? (["va", "vp"] as const)
    : $isMilestoneNode(node)
      ? (["milestone"] as const)
      : $isNoteNode(node)
        ? (["cat"] as const)
        : // A chapter's two runs must be driven in this order — `\cp`'s scan and insertion
          // anchor both depend on `\ca`'s wrapper already being in place, the same dependency
          // a verse's `\vp` has on `\va`.
          (["ca", "cp"] as const);
  for (const kind of kinds)
    $syncAndPendDisplayRun(displayRunDescriptor(kind), node, context.pendingKeys);
}

/**
 * The engine's arming half for a display run whose piece was DESTROYED: the four mutation-listener
 * registrations and the shared handler they all use. Composed into the plugin's `mergeRegister` in
 * the position its registration order requires; the returned teardown unregisters all four.
 */
function registerDestroyedOwnerPend(editor: LexicalEditor, context: MarkerEditContext): () => void {
  // Deletion driver, arming half: a locally-destroyed display-run piece pends its OWNER, read
  // from the previous state — deletion intent comes from the destruction itself, never from
  // caret geometry (the per-kind caret heuristics the transforms apply only recognize specific
  // in-progress caret shapes; a caret left in a shape they don't recognize — e.g. an element-point
  // selection after a run is removed — let the self-healing sync resurrect the "deleted" run
  // from the owner's still-set state). Mutation listeners fire once a commit has already been
  // fully reconciled, so this catches the CROSS-commit case (a deletion whose commit doesn't
  // itself dirty the owner) and serves as the general, node-kind-agnostic sweep; a char span's
  // run is additionally caught SAME-commit, order-independently of which plugin's transforms
  // run first, directly inside the sync's own decision path ($syncDisplayRun with the char
  // descriptor, displayRunSync.utils.ts) — this listener's char coverage is therefore mostly
  // redundant with that (harmless: both write into the same Set) except where this listener
  // sees a destroyed run piece the sync's own removal produced (see the still-wanted guard
  // below).
  // HISTORIC (undo/redo) commits re-pend by re-scanning the RESTORED state directly
  // ($rependPendShapedNodes) — reacting to their destroyed-node diff here as well would just
  // duplicate that work against a state the restore itself, not a user edit, produced. A
  // collaborator's applied update ({@link getApplyingUpdateSource}) is not a local deletion. An
  // owner destroyed in the SAME commit (a whole-construct deletion, or a Tier-2 splice that replaces
  // the owner outright) needs no pend — there is nothing left to settle.
  const $pendOwnersOfDestroyed = (
    mutations: Map<NodeKey, NodeMutation>,
    payload: { updateTags: Set<string>; prevEditorState: EditorState },
  ) => {
    if (
      payload.updateTags.has(HISTORIC_TAG) ||
      // Nodes an annotation change removes (a piece joined back, a text node a mark wrap merged)
      // hand their bytes to a neighbour: nothing was deleted.
      isAnnotationOnly(payload.updateTags, payload.prevEditorState) ||
      getApplyingUpdateSource(editor) === "remote"
    )
      return;
    const destroyedRuns: (DisplayRunOwnerRef & { isPiece: boolean })[] = [];
    payload.prevEditorState.read(() => {
      for (const [key, mutation] of mutations) {
        if (mutation !== "destroyed") continue;
        const destroyed = $getNodeByKey(key);
        if (!destroyed) continue;
        const ref = $ownerOfRunPiece(destroyed);
        if (ref)
          destroyedRuns.push({
            owner: ref.owner,
            kind: ref.kind,
            isPiece: $isPieceContinuation(destroyed),
          });
      }
    });
    if (destroyedRuns.length === 0) return;
    editor.getEditorState().read(() => {
      for (const { owner: previousOwner, kind, isPiece } of destroyedRuns) {
        const owner = $getNodeByKey(previousOwner.getKey());
        if (!owner?.isAttached()) continue;
        // A piece an annotation cut off a run's glyph or value goes when the cut does, joined
        // back into the piece before it: its bytes live on, so only a run that no longer spells
        // what its owner wants lost any.
        if (isPiece) {
          const descriptor = displayRunDescriptor(kind);
          if (
            !$runDiverges(
              descriptor,
              descriptor.scanPieces(owner),
              descriptor.expectedPieces(owner),
            )
          )
            continue;
        }
        // A sync's OWN legitimate heal-removal (the owner's state no longer calls for a run) is
        // also a "destroyed" mutation here. Only pend when the owner's CURRENT state still wants
        // the run: a genuine clear must settle quietly rather than sit pended — and so exempted
        // from healing — until an unrelated caret departure. Keyed on the DESTROYED run's own
        // kind, so clearing a verse's `\va` never blocks its still-set `\vp` from healing, and a
        // milestone (whose glyph pair is unconditional) is never exempted at all.
        if (!displayRunDescriptor(kind).expectedPieces(owner).wantsRun) continue;
        context.pendingKeys.add(owner.getKey());
      }
    });
  };
  return mergeRegister(
    // Registered for the four node classes a display-run piece (or a whole run
    // wrapper) can be — a plain TextNode (a char span's `|…` run, a verse's `\va`/`\vp` value, a
    // milestone's attribute text), a MarkerNode (a run's opening/closing glyphs, which
    // subclasses TextNode), an ImmutableTypedTextNode (a visible/hidden-mode milestone run's
    // DecoratorNode form), or an AttributeRunNode (the wrapper itself, destroyed as a whole —
    // $ownerOfRunPiece, displayRunOwner.utils.ts, recognizes this shape directly).
    // Lexical dispatches mutation listeners by exact node type — MarkerNode being a TextNode
    // subclass does not make the TextNode registration see it, mirroring the transform dispatch
    // the TextNode catch-all transform's own comment documents — so each class needs its own
    // registration.
    editor.registerMutationListener(TextNode, $pendOwnersOfDestroyed),
    editor.registerMutationListener(MarkerNode, $pendOwnersOfDestroyed),
    editor.registerMutationListener(ImmutableTypedTextNode, $pendOwnersOfDestroyed),
    editor.registerMutationListener(AttributeRunNode, $pendOwnersOfDestroyed),
  );
}

/**
 * Whether structure protection would refuse this gesture outright — the same predicates
 * `StructureKeyboardPlugin` decides with, asked before a handler that runs AHEAD of it commits to
 * anything.
 *
 * Two handlers here need the answer early. One arms the paragraph reap from the pre-gesture
 * selection; the other removes a selected range before it decides how to replay a paste. A refusal
 * mutates nothing, so nothing commits and the update listener that resets the arms never runs — an
 * arm left behind reads as fresh provenance on the next unrelated commit, and a range removed ahead
 * of the refusal is the very content protection exists to keep.
 *
 * `intent` names the keystroke's structural effect for the collapsed-caret rules; without it the
 * question is only whether the selection may be REPLACED (cut, paste, drop).
 *
 * Read-only: call inside an update or read.
 */
function $isRefusedByStructureProtection(context: MarkerEditContext, intent?: EditIntent): boolean {
  if (context.structureProtectionMode !== "protected") return false;
  const selection = $getSelection();
  if (!selection) return false;
  return intent
    ? $shouldBlockStructuralEdit(selection, intent)
    : $isRangeSelection(selection) && $shouldBlockSelectionReplacement(selection);
}

/**
 * Readies the selected range for a paste whose clipboard holds only plain text, which Lexical
 * inserts with no command of its own: as `SELECTION_INSERT_CLIPBOARD_NODES_COMMAND`'s handler does
 * for prose that came as nodes.
 *
 * @returns Whether the text was inserted here, leaving nothing for Lexical to do.
 */
function $readyRangeForPlainTextPaste(event: PasteCommandType): boolean {
  const selection = $getSelection();
  const clipboard = event && "clipboardData" in event ? event.clipboardData : null;
  if (!clipboard || !$isRangeSelection(selection)) return false;
  if (clipboard.getData("application/x-lexical-editor") || clipboard.getData("text/html"))
    return false;
  const text = clipboard.getData("text/plain");
  if (!text) return false;
  if (/[\r\n\t]/.test(text)) {
    $removeRangePastedOver(selection);
    return false;
  }
  const isInserted = $replaceRangeWithPastedProse(selection, text);
  if (isInserted) {
    event.preventDefault();
    // Tagged like Lexical's own paste handler, which this one stands in for, so anything that tells
    // a paste apart (the history gives one an undo step of its own) sees this one too.
    $addUpdateTag(PASTE_TAG);
  }
  return isInserted;
}

/**
 * The engine's four `PASTE_COMMAND` claims — the in-note `\fp` break and the chapter-line paste at
 * CRITICAL, the character-stack line replay at HIGH, and the paragraph-split arm at LOW. Kept
 * together because they race on one command and their priorities are what keeps them apart;
 * composed into the plugin's `mergeRegister` in the position that ordering requires (the
 * Standard-view external-paste handler at HIGH is registered BEFORE this, so it wins the tie against
 * the char-stack claim and replays a Standard-view paste's lines itself). The returned teardown
 * unregisters all four.
 */
function registerPasteNormalization(
  editor: LexicalEditor,
  context: MarkerEditContext,
  isStandardView: boolean,
): () => void {
  return mergeRegister(
    editor.registerCommand(
      PASTE_COMMAND,
      (event) => {
        // Inside EXPANDED note content a pasted line break is an `\fp` (footnote-paragraph)
        // break — the same break Enter makes there — never a paragraph split: the generic
        // fall-through would let @lexical/clipboard's per-newline `insertParagraph()` (or its
        // html branch's node insertion) split the paragraph THROUGH the (inline, non-block)
        // note, threading `\p` paragraphs into the footnote. So multi-line pastes whose
        // selection touches an expanded note are claimed and replayed with note semantics.
        //
        // Registered at COMMAND_PRIORITY_CRITICAL: with structure protection on (the
        // Simple-mode default) StructureKeyboardPlugin handles PASTE at HIGH and
        // sanitize-inserts any html-bearing payload before a lower-priority claim could run —
        // but an `\fp` break edits NOTE CONTENT, not document structure, so the in-note claim
        // must win. Outranking the Standard-view external-paste handler
        // ($handlePasteForStandardView, whitespaceDisplay.plugin.utils.ts) at HIGH is fine
        // because this claim runs its own normalization below — it does not depend on that
        // handler running first — but it reuses that handler's exported positional rule
        // (`normalizePastedNbsp`) rather than a divergent mapping of its own, so a display-NBSP
        // here is never corrupted into data any differently than it would be outside a note.
        //
        // The claim covers editor-internal rich pastes (application/x-lexical-editor) too:
        // an internal copy of multi-paragraph text replays REAL paragraph nodes, which
        // inside a note is the very split this claim prevents — its text/plain lines become
        // `\fp` breaks like any other source's. Outside notes (and for single-line pastes)
        // the note gate declines and internal pastes keep their rich node semantics.
        // Hence no `payload.isInternal` guard here, unlike the two claims below.
        //
        // Decline outright when the selection reaches into an opaque block. This claim TIES
        // with OpaqueBlockGuardPlugin's PASTE refusal — CRITICAL is Lexical's ceiling, so
        // there is no rank above it and the winner between the two is registration order —
        // and this handler REMOVES the selected range before deciding, so winning that tie
        // destroyed content of a read-only block. Consulting the guard's own predicate first
        // makes either registration order refuse.
        if ($selectionReachesIntoOpaqueBlock()) return false;
        // Same reason, one rank up: this claim REMOVES the selected range (the replace-selection
        // phase `$handlePasteLinesInNote` shares with Enter) before it decides anything, and it
        // outranks `StructureKeyboardPlugin`'s own paste refusal at HIGH. A selection reaching out
        // of the note across a paragraph boundary or a verse marker is that plugin's to refuse, so
        // ask its predicate here rather than destroying the range ahead of it.
        if ($isRefusedByStructureProtection(context)) return false;
        const payload = getPastePayload(event, editor._config.namespace);
        if (!payload) return false;
        // Cheap gate for the common single-line paste: neither the strip nor the NBSP mapping
        // below can introduce a line break, so a payload with none stays single-line through both
        // and the claim declines either way.
        if (!payload.text.includes("\n")) return false;
        // Standard view: every pasted NBSP is normalized POSITIONALLY here, via the same
        // `normalizePastedNbsp` the Standard-view external-paste handler uses
        // (whitespaceDisplay.plugin.utils.ts) — a display-NBSP (the separator after `\fr`/`\ft`, a
        // note's inter-child spacer) settles to a space exactly as it would outside a note, and
        // only genuine data survives, as the display spelling (`~` or `NBSP_STAND_IN`). Inserted
        // raw an NBSP is indistinguishable from a display-NBSP (a plain space in a run), so
        // serialization would corrupt it into a plain space if left unmapped. A pasted literal `~`
        // is already the display form, or an ordinary character, and passes through unchanged.
        // `\c`/`\id` bytes are dropped first, via the same `stripPastedChapterAndBookId` the
        // external handler uses — note content re-tokenizes literal text through the SAME Tier 2
        // tokenizer a paragraph does, so a pasted `\c`/`\id` landing here is just as reachable (and
        // just as save-poisoning) as one landing in body text.
        //
        // Both run before the line-break test BELOW (the raw gate above only rules out text that
        // never had a break), because the claim below removes the selected range before it inserts
        // anything: a payload the strip reduces to one line, or to nothing, is not a multi-line
        // paste, and is left to the Standard-view claim exactly as that line pasted on its own
        // would be — which, for nothing at all, keeps the selection.
        const withoutChapterOrBookId = isStandardView
          ? stripPastedChapterAndBookId(payload.text)
          : payload.text;
        // Under structure protection a note, like anywhere else, gains no structure marker from a
        // paste that it could not gain from typing.
        const withoutStructure =
          isStandardView && context.structureProtectionMode === "protected"
            ? stripPastedBlockMarkers(withoutChapterOrBookId, context.getMarker)
            : withoutChapterOrBookId;
        const noteText = isStandardView
          ? normalizePastedNbsp(withoutStructure, getNbspSpelling(context.viewOptions))
          : withoutStructure;
        if (noteText.includes("\n")) {
          const lines = noteText.split("\n");
          let outcome = $handlePasteLinesInNote(lines, context.getMarker);
          if (outcome === "declined" && $adoptDomCaretInExpandedNote(editor)) {
            // The editor-state caret had strayed from the user-visible one (a live paste is
            // dispatched async — ClipboardPlugin reads the clipboard first — and selection
            // processing in that gap can park the state caret outside the note, observed on
            // the popover wrapper's marker glyph). The DOM caret was inside expanded note
            // content, so it was adopted; re-run the claim against it.
            outcome = $handlePasteLinesInNote(lines, context.getMarker);
          }
          if (outcome === "handled") {
            // Same contract as the Enter handler: claiming must also preventDefault the DOM
            // event itself, or the browser's native paste still lands after Lexical's
            // (preventDefault-issuing) RichText handler is bypassed.
            event?.preventDefault();
            return true;
          }
          // "needs-plain-split" falls through with the selection removal already applied:
          // the caret's note did not survive, so the rest of the paste is the ordinary
          // paragraph-splitting insertion below — exactly the outside-note behavior.
        }
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(
      PASTE_COMMAND,
      (event) => {
        // A paste landing on a chapter line goes in as it would be typed there (see
        // chapterLine.utils.ts). CRITICAL, ahead of everything that inserts a paste at HIGH:
        // Lexical's own rich-paste insertion and structure protection's html sanitizer both insert
        // nodes at the caret, and a chapter line has no block to insert them into. Disjoint from the
        // in-note claim above, since a chapter line holds no note. Like that claim, it removes a
        // selected range first, so it declines ahead of the opaque-block guard and of structure
        // protection's refusal, both of which it outranks.
        if ($selectionReachesIntoOpaqueBlock()) return false;
        if ($isRefusedByStructureProtection(context)) return false;
        const payload = getPastePayload(event, editor._config.namespace);
        if (!payload) return false;
        const isClaimed = $pasteOnChapterLine(
          payload.text,
          context.structureProtectionMode === "protected",
          () => {
            context.splitExpected.current = true;
          },
          context.getMarker,
          getNbspSpelling(context.viewOptions),
        );
        if (isClaimed) event?.preventDefault();
        return isClaimed;
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(
      PASTE_COMMAND,
      (event) => {
        // A multi-line plain-text paste at a caret inside a character-style stack has to close
        // and reopen that stack at every line break, exactly as Enter does. It cannot get there
        // on its own: @lexical/clipboard inserts the lines with a bare `selection.insertParagraph()`
        // between them, never INSERT_PARAGRAPH_COMMAND, so the INSERT_PARAGRAPH_COMMAND handler
        // never sees it and the
        // generic inline split tears the span — closing marker gone, and every line after the
        // first landing OUTSIDE the reopened style because `insertParagraph` ends by selecting the
        // new block's start.
        //
        // Claimed narrowly and replayed as the same two steps the user would have performed by
        // hand: text, then the command. Only multi-line, since a single line never splits; only
        // inside a stack, so every other paste is left exactly as it was; and never an INTERNAL
        // rich paste, whose real nodes carry structure a line replay would flatten. The bytes come
        // from the one carrier rule every paste claim in this editor shares (`getPastePayload`): a
        // Paratext 9 clipboard's html decoded to USFM, else text/plain when present, else the decoded
        // text/html — some sources (word processors, browsers) ship html alone, and those pastes
        // otherwise reach the generic split and tear the span. Inside a stack that trade is worth it,
        // the same call the in-note claim above makes.
        //
        // At HIGH, and registered AFTER the Standard-view external-paste handler at the same
        // priority. That handler claims every external paste it sees and replays the lines
        // through this same command, so in Standard view this claim is reached only where it
        // declines (a structure-protected document). Unformatted view, where it is not
        // registered at all, is where this claim does its work.
        const payload = getPastePayload(event, editor._config.namespace);
        if (!payload || payload.isInternal || !payload.text) return false;
        const lines = payload.text.split("\n");
        if (lines.length < 2) return false;
        if (!$isSelectionInParagraphCharStack()) return false;
        const selection = $getSelection();
        // The one place the Standard-view handler declines is the one place this claim must decline
        // too. Both register at HIGH and this one is registered LATER within the same
        // `mergeRegister`, so a protected paste the Standard-view handler stands aside from
        // (`$shouldBlockSelectionReplacement`, whitespaceDisplay.plugin.utils.ts) reaches here
        // BEFORE `StructureKeyboardPlugin`'s refusal, which mounts after this plugin. Without this
        // check the line replay below would `removeText()` and split the paragraph — deleting the
        // very verse marker or paragraph boundary structure protection had just refused to let a
        // paste replace.
        if (
          context.structureProtectionMode === "protected" &&
          $isRangeSelection(selection) &&
          $shouldBlockSelectionReplacement(selection)
        )
          return false;
        event?.preventDefault();
        if ($isRangeSelection(selection) && !selection.isCollapsed()) {
          // Removed as text typed over it removes it (`$prepareReplaceSelection`), so the first
          // line goes where the typed text goes, with or without an annotation there.
          if (selection.getNodes().some((node) => $isMarkerNode(node)))
            $removeGlyphRangeTypedOver(selection);
          else $removeRangeHeldByMarks(selection, true);
          if (!selection.isCollapsed()) selection.removeText();
        }
        lines.forEach((line, index) => {
          // The split goes through the command so it takes that handler's char-stack path and arms
          // `splitExpected` for the paragraph transform, exactly as Enter does.
          if (index > 0) editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
          if (line === "") return;
          const lineSelection = $getSelection();
          if ($isRangeSelection(lineSelection)) lineSelection.insertText(line);
        });
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    ),
    editor.registerCommand(
      PASTE_COMMAND,
      (event) => {
        // A multi-line paste splits paragraphs WITHOUT the Enter path: @lexical/clipboard's
        // text/plain handling calls `selection.insertParagraph()` directly per newline (never
        // INSERT_PARAGRAPH_COMMAND), so the INSERT_PARAGRAPH_COMMAND handler can't arm the flag
        // for it. Arm it here instead — the whole paste (RichText's handler runs below this
        // one, at COMMAND_PRIORITY_EDITOR) lands in the same update, so every fresh
        // prefix-less paragraph it creates gets its marker prefix injected instead of being
        // read as marker-deleted and merged straight back into the paragraph above (a paste
        // of three lines collapsed into one). The plugin's update listener resets the flag after
        // the commit, exactly as for Enter. Kept at LOW — BELOW the handlers at HIGH — so a
        // paste consumed there never arms the flag, exactly as before the in-note claim moved
        // up to CRITICAL.
        context.splitExpected.current = true;
        return $readyRangeForPlainTextPaste(event);
      },
      COMMAND_PRIORITY_LOW,
    ),
  );
}

/**
 * The Standard-view marker-editing engine. Tier 1 node
 * transforms keep structural state in sync with edited marker text; completion
 * commands (Enter/blur) resolve mid-edit markers; deletion transforms
 * handle marker-prefix removal (para merge, char unwrap); Ctrl+Space
 * strips character formatting at the caret/selection; Tier 2 re-tokenization
 * handles everything else. Active only when markers are editable text.
 */
export function MarkerEditPlugin({
  viewOptions,
  getMarker,
  logger,
  markerSettleDelayMs,
  structureProtectionMode = "off",
  copyLimit,
}: {
  viewOptions: ViewOptions | undefined;
  /** Project StyleInfo-backed lookup; defaults to the bundled table. */
  getMarker?: MarkerLookup;
  logger?: LoggerBasic;
  /**
   * Idle-settle delay override in milliseconds. `undefined` uses the default
   * ({@link IDLE_SETTLE_DELAY_MS}); `0` arms the idle clock with zero delay — the same
   * commit-adjacent cadence as the caret-departure settle, on the timer clock; a negative value
   * (canonically `-1`) disables the idle clock entirely, so pending edits settle only on caret
   * departure, Enter, blur, or a forced commit — the behavior before the idle clock existed.
   */
  markerSettleDelayMs?: number;
  /**
   * Mirrors `Editor`'s option of the same name. See
   * `MarkerEditContext.structureProtectionMode`.
   */
  structureProtectionMode?: StructureProtectionMode;
  /** `EditorOptions.copyLimit`, which `CopyLimitPlugin` fits a Standard-view copy to. */
  copyLimit?: number;
}): null {
  const [editor] = useLexicalComposerContext();
  const isEnabled = viewOptions?.markerMode === "editable";
  // The standard-view whitespace transform + clipboard normalization travel with the editable
  // marker engine, so they must be active whenever editable markers are on in a spaced+formatted
  // view — for expanded notes too, not only the named `standard` (collapsed) mode. Still gated
  // separately from the rest of this plugin so they do not leak into Unformatted view. Derived in
  // render scope (not inside the registration effect) so it can key that effect: a boolean, so a
  // re-render carrying a NEW viewOptions object with the SAME whitespace-ness never re-registers.
  const isStandardView = !!viewOptions && hasStandardViewWhitespace(viewOptions);

  // The marker-edit engine's live state — its pending set and (critically) the app-placed-caret
  // suppression window — lives on ONE persistent context that outlives re-renders. It is created
  // once per registration (below) and only its WIRING (viewOptions/getMarker/logger) is refreshed
  // per render. Recreating it on every render — which the old single effect did by listing the
  // prop IDENTITIES in its deps — reset the suppression window and, because re-registering the node
  // transforms marks every existing node dirty, re-fired the transforms over the whole document.
  // After an undo that left a literal pending, a host re-render with a fresh viewOptions/getMarker/
  // logger identity (e.g. the re-render a scrRef echo triggers ~100-200ms later) therefore
  // re-settled the just-undone literal with NO user gesture — the "undo re-settles ~1s later" bug.
  // The window must release only on a real in-editor gesture (KEY_DOWN/CLICK), never on a re-render.
  const contextRef = useRef<MarkerEditContext | undefined>(undefined);

  // The idle-settle delay is wiring exactly like viewOptions/getMarker/logger: the registration
  // effect must not depend on it (a changed delay must not tear the engine down or reset the
  // suppression window), so `armIdleSettle` reads it through this ref at every arm — a change
  // takes effect on the next arm, never re-arming an already-ticking timer.
  const markerSettleDelayRef = useRef(markerSettleDelayMs);
  /**
   * Whether the gesture-free settle clocks are suspended (see
   * `SET_MARKER_SETTLE_SUSPENDED_COMMAND`). A ref rather than a local in the registration effect
   * below: that effect re-runs on an editor/enabled/view change, and a suspension must survive one
   * — it is released by the host closing its surface, not by a re-registration.
   */
  const markerSettleSuspendedRef = useRef(false);
  // Wiring too, read by the Standard-view copy and cut claims at each copy or cut.
  const copyLimitRef = useRef(copyLimit);

  // The display-run syncs redraw attribute values from node state, so they must spell a value's
  // no-break space as the adaptor did when it built the run (its `attributeNbspSpelling`, which
  // `$getAttributeNbspDisplaySpelling` derives from this registration), and the writers of bytes
  // that become body text spell one as body text does.
  const nbspDisplaySpelling = hasStandardViewWhitespace(viewOptions)
    ? getNbspSpelling(viewOptions)
    : undefined;
  useEffect(() => {
    if (!isEnabled) return;
    return registerNbspDisplaySpelling(editor, nbspDisplaySpelling);
  }, [editor, isEnabled, nbspDisplaySpelling]);

  // Refresh the wiring on the live context every render, without tearing the engine down. The
  // registration effect below deliberately does NOT depend on these values, so an identity-only
  // prop change reaches the transforms through this mutation instead of through a re-registration.
  useEffect(() => {
    markerSettleDelayRef.current = markerSettleDelayMs;
    copyLimitRef.current = copyLimit;
    const context = contextRef.current;
    if (!context) return;
    if (viewOptions) context.viewOptions = viewOptions;
    context.getMarker = getMarker ?? bundledGetMarker;
    context.logger = logger;
    context.structureProtectionMode = structureProtectionMode;
  }, [viewOptions, getMarker, logger, markerSettleDelayMs, structureProtectionMode, copyLimit]);

  useEffect(() => {
    if (!isEnabled || !viewOptions) return;
    const context: MarkerEditContext = {
      viewOptions,
      getMarker: getMarker ?? bundledGetMarker,
      pendingKeys: new Set<NodeKey>(),
      splitExpected: { current: false },
      wholeParaDeleteExpected: new Set<NodeKey>(),
      collapsedDeleteCaretParas: new Set<NodeKey>(),
      rebuildAttempted: new Set<string>(),
      logger,
      structureProtectionMode,
    };
    contextRef.current = context;
    // Publishes the live pending set to the self-healing display syncs through a side channel.
    // Every attribute-run kind now runs through the ONE shared driver, `$syncDisplayRun`
    // (displayRunSync.utils.ts, `shared`), parameterized by its own descriptor; only the
    // REGISTRATION differs by kind — `char` from CharNodePlugin and `va`/`vp` from
    // TextSpacingPlugin (both `shared-react`), `milestone` and `va`/`vp` again from this plugin's
    // own transforms below. The driver lives below the engine in the module graph and cannot
    // import it directly, but must still leave a pended owner's run alone instead of resurrecting
    // a deletion the engine has not settled yet.
    //
    // The re-derivation a history restore needs is published with it, so any listener that reads
    // the set for a historic commit can bring it current first, whichever listener runs first.
    const unregisterPended = registerPendedDisplayOwners(
      editor,
      context.pendingKeys,
      (restoredState) => {
        // Stale keys are cleared first — they describe the pre-restore document, and a leftover
        // key pointing at a now-canonical node would drive a pointless refused rebuild later.
        context.pendingKeys.clear();
        restoredState.read(() => $rependPendShapedNodes(context));
      },
    );
    // Tracks the caret's node key as of the most recent commit — keyed off the selection FOCUS
    // (the live cursor end, so it stays correct even for a backward range selection), updated
    // synchronously by the update listener below (which never lags, unlike command handlers
    // re-entered from Lexical's async native-DOM selectionchange handling). Read again at
    // resolution time so the deferred resolution below always excepts the node the caret is
    // CURRENTLY in. (Named `*AnchorKey` for historical reasons; the value is the focus/caret node.)
    let lastAnchorKey: NodeKey | undefined;
    // True while the live caret was placed by a programmatic scrRef sync — the CURSOR_CHANGE
    // caret move ScriptureReferencePlugin makes to follow the active scripture reference, which
    // the comments below call a "yank" — and NOT yet re-established by user input. The runtime
    // smoke proved the CURSOR_CHANGE tag-skip alone is insufficient — the yank ejects
    // the caret to the para's marker glyph, then a FOLLOW-ON untagged commit (Lexical's own
    // selectionchange reconcile) sees the caret off the pending node and resolves it → paragraph
    // split. Suppressing resolution across that whole app-placed window (until real user input)
    // keeps the just-typed literal alive. Cleared by the KEY_DOWN and CLICK handlers below
    // (a mouse click is user intent just like a keystroke — a keydown-only clear would leave the
    // window open across mouse-only interaction).
    let appPlacedCaret = false;
    // Set by APP_PLACED_CARET_COMMAND inside the update that moved the caret, and consumed by the
    // update listener for that update's commit — the caret-only counterpart of CURSOR_CHANGE_TAG,
    // which cannot mark a caret-only commit without also marking the user's next one.
    let caretPlacedByApp = false;
    // Where the user's own move put the caret, when a caret guard answered that move by placing the
    // caret again in the same update (the host text past a trailing note). The guard's tag marks the
    // whole commit, so without this the user's departure would read as the app's move.
    let userMoveAnchorKey: NodeKey | undefined;
    // Anchor of the most recent commit (app-placed or not) — the app-placed branch "did this commit move
    // the caret" comparison. Distinct from lastAnchorKey, which deliberately ignores tagged/
    // app-placed moves (it feeds the BLUR except-the-user's-node fallback).
    let lastCommitAnchorKey: NodeKey | undefined;
    // One pending-marker resolution queued at a time; disposed on effect cleanup.
    let resolveQueued = false;
    let disposed = false;
    // Deferred settles that MUTATED back-to-back with no user gesture between them — the
    // termination backstop for the deferred resolve/rebuild cascade (see
    // MAX_SETTLE_CASCADE_DEPTH). Reset by any real in-editor gesture, so the bound is per
    // gesture rather than per session, and by any settle that changed nothing (the cascade
    // reached its fixed point and stopped on its own).
    let settleCascadeDepth = 0;
    /**
     * True — and warns — when the cascade backstop is tripped. Fail safe, loudly: the caller
     * returns without mutating, which produces no commit, so nothing re-queues and the cascade
     * ends here; the pending keys stay pending and settle on the user's next gesture, which
     * resets the depth. The warning names the surviving pends because the scope that keeps
     * rebuilding is always among them. Shared by both settle clocks so they cannot drift.
     */
    const settleCascadeExceeded = () => {
      if (settleCascadeDepth < MAX_SETTLE_CASCADE_DEPTH) return false;
      context.logger?.warn(
        `[MarkerEdit] settle cascade exceeded ${MAX_SETTLE_CASCADE_DEPTH} consecutive ` +
          `mutating passes; leaving ${context.pendingKeys.size} node(s) pending. This is a ` +
          `rebuild that never reaches a fixed point — pending keys: ` +
          `${[...context.pendingKeys].join(", ")}`,
      );
      return true;
    };
    /**
     * The ONE deferred-settle computation, shared by both clocks (they differ only in
     * `exceptKey` and `settleReason`): re-enter through a fresh top-level `editor.update()` and
     * resolve. `settleReason` "idle" — the idle clock's expiry — additionally drops the
     * caret-POSITION grace arms inside the resolve (see `SettleReason`), because a full idle
     * period means no gesture is in progress at the held site. Only ever called from a fresh
     * macrotask/microtask, never synchronously from a listener.
     */
    const settlePendingNow = (
      exceptKey: NodeKey | undefined,
      settleReason: SettleReason = "departure",
      skipDomSelectionWhenBlurred = false,
    ) => {
      // A settle that runs while the editor does NOT hold DOM focus must not re-assert the DOM
      // selection: Lexical would pull the caret, and focus with it, back into an editor the user
      // has already left. `commitPendingMarkerEdits` guards its own settle the same way.
      const skipDomSelection = skipDomSelectionWhenBlurred && !editorHoldsDomFocus(editor);
      const releaseTag = skipDomSelection
        ? releaseTagsAfterNextCommit(editor, SKIP_DOM_SELECTION_TAG)
        : undefined;
      editor.update(
        () => {
          if (skipDomSelection) $addUpdateTag(SKIP_DOM_SELECTION_TAG);
          // Without annotation marks this update's caret, read back from the DOM, is where Lexical
          // resolves it; a caret at the start of a node right after a mark is put there too, so the
          // settle's caret-held checks read the caret the unmarked document has.
          $restCaretThroughMarks();
          const mutated = $settleWithoutOwnUndoEntry(() =>
            $resolvePendingMarkers(context, exceptKey, settleReason),
          );
          settleCascadeDepth = mutated ? settleCascadeDepth + 1 : 0;
        },
        // DISCRETE whenever the tag is in play, the way `commitPendingMarkerEdits` does it:
        // Lexical commits inside the call only for a discrete update (`_flushSync`) and otherwise
        // schedules the commit on a microtask, so the release below would disarm before the commit
        // it exists to catch. A settle that only moves the selection — which an update running
        // outside an event can produce on its own, by re-reading the DOM selection — would then
        // leave the tag pending to ride onto the next commit, where it stops a later `focus()`
        // from focusing the editor.
        skipDomSelection ? { discrete: true } : undefined,
      );
      // Safe here because the update above was discrete: the commit has really happened, so this
      // either strips a spent listener or disarms one whose update committed nothing.
      releaseTag?.();
    };
    /**
     * Whether the editor has actually lost focus since the current suspension began. The
     * `FOCUS_COMMAND` safeguard needs it: a host suspends synchronously in its trigger keydown,
     * BEFORE focus moves to the surface, so there is a window where the suspension is in force and
     * the editor still holds focus. Any commit in that window can make Lexical re-assert the DOM
     * selection and focus the root, which fires `FOCUS_COMMAND` — and a safeguard keyed on focus
     * alone would lift the suspension there, before the surface had ever taken focus.
     */
    let blurredWhileSuspended = false;
    /**
     * The focus-then-wait lift, while one is pending. A mid-session focus is BRIEF — the host's
     * commit returns focus to apply an edit, and either a replacement surface retakes focus within
     * a few hundred milliseconds or the host resumes — so a focus that is still held when this
     * fires is the signature of a suspension nobody is going to release.
     */
    let pendingSuspensionLift: ReturnType<typeof setTimeout> | undefined;
    const cancelPendingSuspensionLift = () => {
      if (pendingSuspensionLift !== undefined) clearTimeout(pendingSuspensionLift);
      pendingSuspensionLift = undefined;
    };
    /**
     * Apply a suspension change. Shared by the host's `SET_MARKER_SETTLE_SUSPENDED_COMMAND` and
     * by the `FOCUS_COMMAND` safeguard that lifts a suspension the host never resumed.
     */
    const applyMarkerSettleSuspended = (suspended: boolean) => {
      // Idempotent: a host driving this from an effect can redispatch the value already in
      // force, and the resume branch below RE-ARMS the idle clock. Without this, a redundant
      // resume on every render would push the settle out by a fresh full delay each time and
      // starve the clock indefinitely — a failure whose symptom (markers never settle on an
      // idle pause) looks nothing like its cause.
      if (markerSettleSuspendedRef.current === suspended) return;
      markerSettleSuspendedRef.current = suspended;
      blurredWhileSuspended = false;
      // Cancel on resume, and on a fresh suspend: either way the host is driving it deliberately,
      // so a lift armed by an earlier focus no longer describes anything.
      cancelPendingSuspensionLift();
      if (suspended) {
        // Cancel a timer that is ALREADY ticking. This is the part a delay change cannot do:
        // `markerSettleDelayMs: -1` is only read the next time something arms the clock, so a
        // timer armed before the host suspended would still fire — closing the surface that
        // suspended it one idle delay later.
        if (idleSettleTimer !== undefined) clearTimeout(idleSettleTimer);
        idleSettleTimer = undefined;
      } else {
        // Resume: settle what the suspension held, rather than waiting out a fresh idle delay.
        // Paratext 9 reformats when its marker palette CLOSES, and resume is that moment. Merely
        // re-arming the idle clock leaves two gaps: edits made while suspended — including the
        // host's own typed commits, which apply before the session ends — reformat an idle delay
        // after the surface closed, which reads as spontaneous; and with the idle clock turned off
        // (`markerSettleDelayMs: -1`, which a host may choose) nothing re-arms at all, so they stay
        // pending until the next keystroke or click, whenever that comes.
        //
        // Deferred to a microtask for the reason the departure path defers: `settlePendingNow`
        // re-enters through a fresh top-level `editor.update()`, which must never run
        // synchronously from inside a listener.
        queueMicrotask(() => {
          if (disposed) return;
          // A suspend that landed in the meantime wins — the next resume settles instead.
          if (markerSettleSuspendedRef.current) return;
          // Departure-style, under the same conditions every other settle trigger honours:
          // everything pending EXCEPT the node the caret is parked in, which a palette's own
          // apply still needs. `lastAnchorKey` is read here rather than at dispatch so the
          // freshest anchor wins, exactly as the departure microtask does.
          // Opts into the blurred-settle guard: a resume typically arrives as the host's surface
          // closes, which is exactly when the editor may not have focus back yet.
          if (!appPlacedCaret && !settleCascadeExceeded())
            settlePendingNow(lastAnchorKey, "departure", true);
          // Always re-arm, including when the settle above was skipped: the caret's own node
          // is still pending and the idle clock is what eventually takes it.
          armIdleSettle();
        });
      }
    };
    // The idle debounce — the SECOND settle clock. Re-armed (a full delay from now) by every
    // non-suppressed commit via the update listener below, and by the same gestures that reset
    // `settleCascadeDepth` (the KEY_DOWN and CLICK handlers). An expiry runs the SAME settle
    // computation the caret-departure clock runs, but with NO except-key: after a full idle
    // period even the node under the caret settles — PT9's debounced reformat, which the
    // departure clock by design never performs. The callback runs on a fresh macrotask, so
    // re-entering through a top-level `editor.update()` (inside `settlePendingNow`) follows the
    // same discipline as the deferred microtask below — never `editor.update` from a listener.
    let idleSettleTimer: ReturnType<typeof setTimeout> | undefined;
    const armIdleSettle = () => {
      if (idleSettleTimer !== undefined) clearTimeout(idleSettleTimer);
      idleSettleTimer = undefined;
      if (disposed || context.pendingKeys.size === 0) return;
      // Suspended by the host (a marker palette is open): never arm. The suspend command cancels
      // anything already ticking, and the resume settles what was held before re-arming — see
      // the handler itself.
      if (markerSettleSuspendedRef.current) return;
      const delay = markerSettleDelayRef.current ?? IDLE_SETTLE_DELAY_MS;
      // A negative delay (canonically -1) turns the idle clock OFF: the timer armed above was
      // cleared and nothing re-arms, so only the departure/Enter/blur/forced-commit paths
      // settle — the pre-idle-clock behavior. Zero is a real delay: the clock fires on the
      // next timer tick after the arming commit, commit-adjacent like the departure microtask.
      if (delay < 0) return;
      idleSettleTimer = setTimeout(() => {
        idleSettleTimer = undefined;
        if (disposed || context.pendingKeys.size === 0) return;
        // The app-placed-caret window binds this clock exactly as it binds the departure and
        // forced-commit clocks: an idle expiry carries no user intent over restored/yanked
        // content, and a timer armed BEFORE the window opened (typing, then an undo or a
        // scrRef yank) would otherwise re-settle the very literal the window exists to
        // protect. No re-arm here — the window releases only on a real gesture
        // (KEY_DOWN/CLICK), and those gestures re-arm.
        if (appPlacedCaret) return;
        // Deliberately NO isComposing() guard: none of the other settle paths carry one (the
        // departure clock settles non-anchor pends during a composition today), and every
        // settle trigger must run the same computation under the same conditions — a guard only
        // one clock applies is exactly the clock divergence that rule forbids. If
        // mid-composition settling needs suppressing, it belongs in the SHARED computation,
        // decided with a real-IME repro.
        if (settleCascadeExceeded()) return;
        settlePendingNow(undefined, "idle");
      }, delay);
    };
    const unregister = mergeRegister(
      editor.registerNodeTransform(MarkerNode, (node) => {
        if ($skipsEnginePass(editor, node)) return;
        // A glyph an annotation cuts into pieces is one glyph: its head's pass covers it whole.
        if ($deferToPieceHead(node)) return;
        $markerNodeTransform(node, context);
        // A run can ride loose for one transient commit — heal-forward wraps `\va` and `\vp`
        // independently, so mid-edit caret-grace on one marker can leave the other unwrapped. A
        // dirtied loose glyph is the only signal its owner's run changed: the verse itself stays
        // clean, and there is no wrapper to dirty. Unlike the retired opener-only walk this
        // replaced, a dirtied loose `\va*`/`\vp*` CLOSER now also re-drives the owner here too —
        // harmless, since the sync's heal/pend decisions are caret- and divergence-gated and
        // idempotent, so the extra invocation is either a no-op or legitimate earlier healing,
        // matching the destruction-listener path's own closer-inclusive classification. A note's
        // loose `\cat` glyphs and a chapter's loose `\ca` glyphs re-drive their owners the same
        // way — and so do a MILESTONE's LOOSE glyphs: a loose milestone run has no wrapper to
        // dirty and editing a glyph's bytes does not dirty the MilestoneNode itself, so this is
        // the only transform that can pend the milestone before the next commit's $writeRun
        // rebuilds a canonical run beside the user's edited glyph. Loose ONLY: a WRAPPED
        // milestone glyph already re-drives through the AttributeRunNode transform, and its
        // in-glyph typed bytes belong to the typed-byte pend — re-driving it here routed them
        // into the display settle, which canonicalized the glyph and discarded the byte.
        const ref = $ownerOfRunPiece(node);
        if (
          ref &&
          ($isVerseNode(ref.owner) ||
            $isNoteNode(ref.owner) ||
            $isChapterNode(ref.owner) ||
            ($isMilestoneNode(ref.owner) &&
              $milestoneAttributeRunPieces(ref.owner).wrapper === undefined))
        )
          $syncAndPendOwner(ref.owner, context);
      }),
      editor.registerNodeTransform(VerseNode, (node) => {
        if ($skipsEnginePass(editor, node)) return;
        // A verse an annotation cuts into pieces is one verse: its head's pass covers it whole.
        if ($deferToPieceHead(node)) return;
        $verseNodeTransform(node, context);
        // Same grace/pend pairing for a deleted or diverged \va/\vp attribute run
        // (displayRunSync.utils.ts): while the caret holds a run's site, the sync leaves it alone,
        // so pend the verse here for the caret-departure settle — otherwise a full-run deletion
        // never re-tokenizes and the sync just re-derives the run from the still-set
        // altnumber/pubnumber (the deletion silently undoes itself). $syncAndPendOwner also
        // re-runs the sync itself here — redundant with TextSpacingPlugin's own VerseNode
        // transform in the same pass, but idempotent, so the verse's grace/pend pairing lives in
        // exactly one place regardless of which transform a given commit happens to dirty.
        $syncAndPendOwner(node, context);
      }),
      editor.registerNodeTransform(ChapterNode, (node) => {
        if ($skipsEnginePass(editor, node)) return;
        $chapterNodeTransform(node);
        // Self-healing `\ca` alternate-number run + the grace/pend pairing, the same shape the
        // NoteNode transform below carries for `\cat`.
        if (node.isAttached()) $syncAndPendOwner(node, context);
      }),
      editor.registerNodeTransform(ParaNode, (node) => {
        if ($skipsEnginePass(editor, node)) return;
        $paraMarkerDeletionTransform(node, context);
      }),
      editor.registerNodeTransform(ImpliedParaNode, (node) => {
        // A collaborator's deletion is theirs to complete.
        if ($skipsEnginePass(editor, node) || getApplyingUpdateSource(editor) === "remote") return;
        $restoreDefaultParaTransform(node, context);
      }),
      editor.registerNodeTransform(CharNode, (node) => {
        if ($skipsEnginePass(editor, node)) return;
        $charNodeDeletionTransform(node, context);
        // Pend only — do NOT sync here. The char kind's sync has exactly one registration home,
        // CharNodePlugin.tsx (shared-react); this engine owns only the pend half for chars —
        // unlike VerseNode/MilestoneNode, which have no other unconditional registration home
        // and so are synced AND pended here. That is not just a style choice: several test
        // hosts mount this engine WITHOUT CharNodePlugin (e.g. markerEdit.test-helpers.tsx's
        // `testEnvironment`), so calling $syncDisplayRun here too would derive/clear runs on
        // those hosts that today never get one — a real behavior change, not a free convergent
        // no-op. Whatever the char span owns and CharNodePlugin's own sync left alone under
        // caret-grace — its opener separator, its attribute display run — still pends here for
        // the caret-departure settle.
        for (const kind of ["separator", "char"] as const) {
          if (node.isAttached() && $caretHoldsRunSite(displayRunDescriptor(kind), node))
            context.pendingKeys.add(node.getKey());
        }
      }),
      // Self-healing milestone display run (the shared $syncDisplayRun driver,
      // displayRunSync.utils.ts, parameterized by the milestone descriptor): a `MilestoneNode`
      // exists in every markerMode, so — unlike CharNode/VerseNode, whose editable-only node types
      // make an ungated shared-react plugin registration safe — this sync is registered HERE, gated by
      // this whole plugin's markerMode-"editable" check, so visible/hidden mode's
      // ImmutableTypedTextNode-based milestone runs (built by the adaptor, never edited) are never
      // touched. Same grace/pend pairing as the char/verse cases: while the caret holds the run's
      // site — inside the attribute text (reachable when a remote collab update changes
      // sid/eid/unknownAttributes while the local caret is mid-editing that same run), or at a
      // just-deleted run's insertion point (the run is the milestone's entire byte
      // representation, so deleting all of it must delete the milestone, not resurrect the run)
      // — the sync leaves it alone and the milestone is pended for the caret-departure settle
      // ($resolvePendingMarkers).
      editor.registerNodeTransform(MilestoneNode, (node) => {
        if ($skipsEnginePass(editor, node)) return;
        $syncAndPendOwner(node, context);
      }),
      editor.registerNodeTransform(AttributeRunNode, (node) => {
        if ($skipsEnginePass(editor, node)) return;
        // A piece INSIDE the wrapper being edited or removed dirties the WRAPPER, not the leaf
        // owner: a DecoratorNode-based MilestoneNode, a following-sibling-shaped verse run, and a
        // note's child-positioned `\cat` run would otherwise never notice. Re-drive the owner's
        // own sync/pend off the wrapper.
        const ref = $ownerOfRunPiece(node);
        if (!ref) return;
        if (
          $isMilestoneNode(ref.owner) ||
          $isVerseNode(ref.owner) ||
          $isNoteNode(ref.owner) ||
          $isChapterNode(ref.owner)
        )
          $syncAndPendOwner(ref.owner, context);
      }),
      editor.registerNodeTransform(NoteNode, (node) => {
        if ($skipsEnginePass(editor, node)) return;
        $noteDeletionTransform(node, context);
        $restoreRemovedNoteCaller(node, context);
        $keepProtectedNoteCloser(node);
        // Self-healing `\cat` category run + the grace/pend pairing, exactly the shape the
        // MilestoneNode transform above uses: a NoteNode exists in every markerMode, so the cat
        // sync is registered HERE, gated by this whole plugin's markerMode-"editable" check —
        // collapsed notes and visible/hidden modes are never touched (the descriptor's
        // expectedPieces additionally refuses collapsed notes, so even an editable collapsed note
        // never grows a run).
        $syncAndPendOwner(node, context);
      }),
      // Unmatched-marker bytes are editable text in this mode; their edits pend and settle
      // exactly like closer-glyph edits (see $unmatchedNodeTransform). Its own registration —
      // Lexical dispatches transforms by exact node type, so neither the TextNode catch-all
      // below nor the MarkerNode transform above ever fires for this subclass.
      editor.registerNodeTransform(ImmutableUnmatchedNode, (node) => {
        if ($skipsEnginePass(editor, node)) return;
        $unmatchedNodeTransform(node, context);
      }),
      // Plain-TextNode catch-all for typed/pasted literal backslash sequences (Tier 2).
      // Lexical dispatches transforms by exact node type, so this never fires for
      // MarkerNode/VerseNode subclasses — TextSpacingPlugin relies on the same fact.
      editor.registerNodeTransform(TextNode, (node) => {
        if ($skipsEnginePass(editor, node)) return;
        $textNodeTier2Transform(node, context);
      }),
      // Plain TextNodes can't emit a DOM class from node state the way
      // ImmutableTypedTextNode does in createDOM(), so a char span's own `|…` attribute run
      // (textType "attribute") renders without the `.attribute` dim-until-hover styling that PT9
      // applies. DOM-only decoration from OUTSIDE the update cycle reconciles it post-render — no
      // editor.update here, since mutating state from inside a mutation listener risks a cascading
      // update loop. skipInitialization: false so nodes already in the initial editor state (not
      // just later edits) get the class too.
      //
      // A value riding INSIDE an AttributeRunNode wrapper (a verse's \va/\vp value, or a
      // milestone's attribute text) is styled entirely by the WRAPPER's own DOM class
      // (AttributeRunNode.createDOM: "attribute-run" always — dim, matching plain `.attribute` —
      // plus "usfm_va"/"usfm_vp" for those two runKinds, PT9's green/blue superscript). `color`
      // and `font-size` are both inherited properties, so they cascade from the wrapper down to
      // its children for free; adding a class DIRECTLY to the value here would fight that
      // inheritance rather than add to it — a rule that targets an element directly always wins
      // over an inherited value, no matter how much lower its own specificity is than the
      // ancestor's rule, so a wrapped value that ALSO carried its own `.attribute`/`usfm_va` class
      // silently reverted a verse's green/blue value back to plain dim gray, and doubled the
      // wrapper's own font-size/vertical-align on top of an identical direct copy of the same
      // rule (this is the shape the mutation listener used to build BEFORE wrapping landed, kept
      // unintentionally after — the wrapper's own class was always meant to be the run's ONLY
      // styling source). Skip any value whose parent is a wrapper entirely; only a genuinely
      // UNWRAPPED value still needs its own class here — a char span's own run, which never gets
      // a wrapper at all (a leaf CharNode's attribute run lives inside it as ordinary children,
      // per AttributeRunNode.ts). A verse/milestone value the heal-forward sync has not yet
      // wrapped (mid-edit grace defers the wrap the same way it defers a content fix —
      // attributeDisplay.utils.ts) gets only the generic dim `.attribute` class below, not the
      // marker-specific `usfm_va`/`usfm_vp` superscript coloring, until the wrap lands — a brief,
      // imperceptible gap in a transient shape nothing at rest builds anymore.
      editor.registerMutationListener(
        TextNode,
        (mutations) => {
          editor.getEditorState().read(() => {
            for (const [key, mutation] of mutations) {
              if (mutation === "destroyed") continue;
              const node = $getNodeByKey(key);
              if (!$isTextNode(node) || $getState(node, textTypeState) !== "attribute") continue;
              if ($isAttributeRunNode(node.getParent())) continue;
              editor.getElementByKey(key)?.classList.add("attribute");
            }
          });
        },
        { skipInitialization: false },
      ),
      registerDestroyedOwnerPend(editor, context),
      // Standard-view-only whitespace display invariant and clipboard
      // normalization. Gated separately from the rest of this plugin (which is
      // markerMode-gated and also active in Unformatted view) — must not leak there.
      ...(isStandardView
        ? [
            editor.registerNodeTransform(TextNode, (node) => {
              if (editor.isComposing()) return;
              $displayWhitespaceTransform(node);
            }),
            registerTypedNbspSpelling(editor, () => getNbspSpelling(context.viewOptions)),
            registerNbspStandInFont(editor),
            // Never claims the drag: the plugins that refuse one run ahead of this at HIGH.
            editor.registerCommand(
              DRAGSTART_COMMAND,
              (event) => {
                $setStandardViewDragData(
                  event,
                  editor,
                  getNbspSpelling(context.viewOptions),
                  context.logger,
                );
                return false;
              },
              COMMAND_PRIORITY_LOW,
            ),
            editor.registerCommand(
              COPY_COMMAND,
              (event) =>
                $handleCopyForStandardView(
                  // COPY_COMMAND's payload is `ClipboardEvent | KeyboardEvent | null`. A plain
                  // `event instanceof ClipboardEvent` narrows this correctly in real browsers,
                  // but jsdom (our test environment) doesn't implement `ClipboardEvent` at all —
                  // `instanceof` against the undefined global throws — so this duck-checks the
                  // one property `$handleCopyForStandardView` actually needs instead.
                  event && typeof event === "object" && "clipboardData" in event ? event : null,
                  editor,
                  false,
                  copyLimitRef.current,
                  getNbspSpelling(context.viewOptions),
                  context.logger,
                ),
              COMMAND_PRIORITY_HIGH,
            ),
            editor.registerCommand(
              CUT_COMMAND,
              (event) =>
                // A structure-protected document's cut of a selection `StructureKeyboardPlugin`
                // refuses to replace is that plugin's to refuse: it registers CUT at CRITICAL for
                // exactly that reason, so it has already had its turn by the time this claim runs
                // and a selection reaching here is one it allowed.
                $handleCopyForStandardView(
                  event && typeof event === "object" && "clipboardData" in event ? event : null,
                  editor,
                  true,
                  copyLimitRef.current,
                  getNbspSpelling(context.viewOptions),
                  context.logger,
                ),
              COMMAND_PRIORITY_HIGH,
            ),
            editor.registerCommand(
              PASTE_COMMAND,
              (event) =>
                $handlePasteForStandardView(
                  // Same jsdom-safe duck-check as COPY above.
                  event && typeof event === "object" && "clipboardData" in event
                    ? (event as ClipboardEvent)
                    : null,
                  context.structureProtectionMode === "protected",
                  // Consumed by $paraMarkerDeletionTransform below, same as the
                  // INSERT_PARAGRAPH_COMMAND and LOW-priority PASTE_COMMAND handlers arm it for
                  // the paste paths that reach them — this HIGH-priority claim reaches the
                  // former only from its second line on, and the latter never.
                  () => {
                    context.splitExpected.current = true;
                  },
                  context.getMarker,
                  getNbspSpelling(context.viewOptions),
                ),
              COMMAND_PRIORITY_HIGH,
            ),
          ]
        : []),
      editor.registerCommand(
        CUT_COMMAND,
        () => {
          // Cutting a whole paragraph is the same whole-representation deletion as the delete
          // keys — arm the paragraph reap from the pre-cut selection. CRITICAL so it runs ahead
          // of whichever handler performs the removal (the standard-view CUT claim at HIGH,
          // `CopyLimitPlugin`'s plain-text cut at NORMAL, or Lexical's own at EDITOR); never
          // claims the event.
          //
          // A refused cut deletes nothing, so it must arm nothing: nothing commits, the update
          // listener never resets the arm, and an unrelated later commit would read it as this
          // gesture's provenance. So ask each refusal that outranks or ties with this handler.
          // Unlike the delete keys below, this arm cannot expire on a microtask: Lexical's own cut
          // (the one Unformatted view uses) removes the range only after an `await`. A copy limit
          // has already shortened the selection by now, so the arm covers what the cut removes.
          if (!$isRefusedByStructureProtection(context) && !$selectionReachesIntoOpaqueBlock())
            $armWholeParaDeletion(context);
          return false;
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
      editor.registerCommand(
        CONTROLLED_TEXT_INSERTION_COMMAND,
        () => {
          // Typing over a glyph-touching selection performs the delete half here (see
          // $prepareReplaceSelection). NORMAL priority: below structure protection's HIGH block
          // (a protected selection must be refused before anything deletes it), above the
          // default insertion at EDITOR; never claims the command.
          if (editor.isComposing()) return false;
          $prepareReplaceSelection(context);
          return false;
        },
        COMMAND_PRIORITY_NORMAL,
      ),
      editor.registerCommand(
        SELECTION_INSERT_CLIPBOARD_NODES_COMMAND,
        // Prose pasted as nodes is typed in by `registerInlineProsePaste`, at LOW, so its range is
        // removed first as any pasted text's is. NORMAL, behind structure protection's refusals.
        ({ nodes, selection }) =>
          $isRangeSelection(selection) &&
          nodes.length > 0 &&
          nodes.every($isPlainProse) &&
          $replaceRangeWithPastedProse(
            selection,
            nodes.map((node) => node.getTextContent()).join(""),
          ),
        COMMAND_PRIORITY_NORMAL,
      ),
      editor.registerCommand(
        DELETE_CHARACTER_COMMAND,
        (isBackward: boolean) => {
          // NORMAL priority: below the HIGH refusals (structure protection, opaque blocks), which
          // must see the delete first, and above the rich-text delete at EDITOR.
          if (isBackward || editor.isComposing()) return false;
          return $deleteLastOpenerGlyphCharForward();
        },
        COMMAND_PRIORITY_NORMAL,
      ),
      editor.registerCommand(
        CLICK_COMMAND,
        () => {
          // A mouse click re-establishes user intent over the caret, ending the app-placed
          // suppression window opened by a scrRef-sync yank — same contract as KEY_DOWN below.
          // Without this, literals typed before a yank could never settle via a mouse-only
          // caret departure.
          appPlacedCaret = false;
          settleCascadeDepth = 0;
          // A gesture is user activity: push the idle settle clock back a full delay (the
          // same reset points as settleCascadeDepth).
          armIdleSettle();
          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(
        KEY_DOWN_COMMAND,
        (event: KeyboardEvent) => {
          // Any real keystroke re-establishes user intent over the caret, ending the app-placed
          // suppression window opened by a scrRef-sync yank. Runs for every keydown,
          // ahead of the Ctrl+Space handling below.
          appPlacedCaret = false;
          settleCascadeDepth = 0;
          // A gesture is user activity: push the idle settle clock back a full delay (the
          // same reset points as settleCascadeDepth).
          armIdleSettle();
          // Deletion driver, paragraph arms: record — from the still-intact selection, before
          // Lexical's own delete handling runs at lower priority — which paragraphs this delete
          // gesture covers whole (selection arm), or which paragraph the collapsed caret sits
          // in (collapsed arm: a backspace chain that empties it dissolves it), so the
          // paragraph transform can reap them by provenance. Never claims the key.
          //
          // A refused keystroke deletes nothing, so an arm left for it would be read as this
          // gesture's provenance by an unrelated later commit. Structure protection's refusal is
          // asked up front; every other refusal (the opaque-block guard, guarded mode's first
          // press, any added later) is covered by expiring the arms on a microtask. The rich-text
          // delete keys run inside this same KEY_DOWN dispatch — Lexical's default KEY_DOWN
          // handler dispatches the delete command synchronously — but the commit, queued on a
          // microtask when the dispatch ends, runs the paragraph transform again when the
          // selection changed. So the arms expire on the microtask after that one.
          if (
            (event.key === "Backspace" || event.key === "Delete") &&
            !$isRefusedByStructureProtection(context, keyDownToIntent(event))
          ) {
            $armWholeParaDeletion(context);
            $armCollapsedParaDeletion(context);
            queueMicrotask(() =>
              queueMicrotask(() => {
                context.wholeParaDeleteExpected?.clear();
                context.collapsedDeleteCaretParas?.clear();
              }),
            );
          }
          // Ctrl+Space collides with the composition trigger of several IMEs (Chinese/Japanese
          // input methods bind it to switch or commit), so mid-composition the keystroke belongs
          // to the IME, not to us: acting on it would restructure character spans under a
          // selection the user is still assembling, and the composition would then commit into
          // whatever the split left behind. Decline and let it through — the same guard every
          // node transform in this plugin applies, for the same reason.
          if (editor.isComposing()) return false;
          if (!event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return false;
          if (event.key !== " " && event.code !== "Space") return false;
          // Only claim the keystroke (preventDefault + return true) when we actually acted;
          // otherwise let it fall through untouched (e.g. no range selection).
          if (!$removeCharFormattingFromSelection()) return false;
          event.preventDefault();
          return true;
        },
        COMMAND_PRIORITY_HIGH,
      ),
      editor.registerCommand(
        KEY_ENTER_COMMAND,
        (event) => {
          // PT9 SmartEnter: Enter inside expanded note content starts an `\fp`
          // footnote-paragraph span instead of splitting the (inline, non-block) note; Enter
          // inside marker glyph text is swallowed (complete the marker, don't split).
          //
          // Whenever this handler CLAIMS the key (returns true), it must also preventDefault the
          // DOM event itself: returning true suppresses Lexical's RichText
          // KEY_ENTER handler — including the preventDefault RichText would have issued — so
          // without this the BROWSER's native contenteditable Enter still splits the DOM and
          // Lexical reconciles that into a real paragraph split. Invisible in jsdom (no native
          // editing engine); live it split the footnote popover's wrapper paragraph with the
          // caret genuinely inside the note. Deriving `claimed` once keeps the preventDefault and
          // the return value from drifting apart as claim paths are added. `||` preserves the
          // ordering: `$handleEnterInNote` runs (and may edit the note) first; the in-marker
          // check only runs when the note path declined.
          const noteOutcome = $handleEnterInNote();
          // The note path removed a selection but left the caret with no intact note at it
          // (a boundary-crossing range, or the removal destroyed the note's opening glyph):
          // Enter finishes as a NORMAL paragraph split. Claiming the key bypasses RichText's
          // KEY_ENTER — which would have dispatched exactly this — so dispatch it here: the
          // INSERT_PARAGRAPH handler below sets `splitExpected` and RichText's own handler
          // performs the split, giving the new paragraph its marker prefix instead of letting
          // the paragraph transform merge it straight back.
          if (noteOutcome === "needs-plain-split")
            editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
          const claimed = noteOutcome !== "declined" || $isSelectionInMarkerNode();
          if (claimed) event?.preventDefault();
          // Deliberately NOT wrapped in `$settleWithoutOwnUndoEntry`: this update already carries
          // the user's own Enter, so it IS the entry the settle belongs in. Merging here would
          // fold the Enter itself into the previous entry and cost the user a separate undo for
          // the keystroke they actually pressed.
          $resolvePendingMarkers(context);
          return claimed;
        },
        COMMAND_PRIORITY_HIGH,
      ),
      // A chapter line cannot be split: Enter there starts a `\p` after it (see
      // chapterLine.utils.ts), and so does a line break, which `LineBreakPlugin` runs as Enter.
      // CRITICAL so it runs ahead of every split, including this plugin's own char-stack split
      // below.
      editor.registerCommand(
        INSERT_PARAGRAPH_COMMAND,
        () => $splitOnChapterLine(PARA_MARKER_DEFAULT, context.viewOptions),
        COMMAND_PRIORITY_CRITICAL,
      ),
      // Typed text holding a line break (dictation, autocorrect, an extension's insertion) goes in,
      // in Standard view, as a plain-text paste of it does: Standard's paste claims (a note's `\fp`
      // break, a chapter line, the character-stack and external-paste line replays) then give it
      // the paragraph breaks a pasted line break gets, where Lexical's own insertion would keep the
      // line break in the text. LOW, as the drop claim below.
      editor.registerCommand(
        CONTROLLED_TEXT_INSERTION_COMMAND,
        (payload) => {
          if (typeof payload !== "string" || !hasStandardViewWhitespace(context.viewOptions))
            return false;
          if (!LINE_BREAK_IN_TEXT.test(payload)) return false;
          return editor.dispatchCommand(
            PASTE_COMMAND,
            plainTextPaste(withNewlineLineBreaks(payload)),
          );
        },
        COMMAND_PRIORITY_LOW,
      ),
      // A drop inserts through Lexical's clipboard path, which splits at every line break without
      // going through INSERT_PARAGRAPH_COMMAND, so a drop on a chapter line is claimed and goes in
      // as a paste there does, and in Standard view every other drop goes in as a paste does too
      // ($handleDropForStandardView). LOW: below structure protection's HIGH block and the NORMAL
      // replace-selection delete, above Lexical's own insertion at EDITOR.
      editor.registerCommand(
        CONTROLLED_TEXT_INSERTION_COMMAND,
        (payload) => {
          if (typeof payload === "string" || !payload.dataTransfer) return false;
          const isProtected = context.structureProtectionMode === "protected";
          const armSplitExpected = () => {
            context.splitExpected.current = true;
          };
          const nbspSpelling = getNbspSpelling(context.viewOptions);
          const { text } = getDataTransferPayload(payload.dataTransfer, editor._config.namespace);
          if (
            text &&
            $pasteOnChapterLine(
              text,
              isProtected,
              armSplitExpected,
              context.getMarker,
              nbspSpelling,
            )
          )
            return true;
          return (
            hasStandardViewWhitespace(context.viewOptions) &&
            $handleDropForStandardView(
              payload.dataTransfer,
              isProtected,
              armSplitExpected,
              context.getMarker,
              nbspSpelling,
            )
          );
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(
        INSERT_PARAGRAPH_COMMAND,
        () => {
          context.splitExpected.current = true; // consumed by $paraMarkerDeletionTransform below
          // A caret inside character-styled text needs the style stack closed on the left and
          // reopened in the new paragraph. The generic rich-text split builds a glyph-less
          // continuation span instead, which the deletion transform then unwraps — the tail comes
          // out unformatted with its closing markers gone. Claiming the command performs the whole
          // split here so the generic one never runs on this shape.
          return $splitParagraphAtCharStack();
        },
        COMMAND_PRIORITY_HIGH,
      ),
      registerPasteNormalization(editor, context, isStandardView),
      // Below every view's own copy (Standard view's at HIGH) and the copy limit's, above
      // Lexical's own copy at EDITOR, which writes the cuts annotations make in the tree.
      ...([COPY_COMMAND, CUT_COMMAND] as const).map((command) =>
        editor.registerCommand(
          command,
          (event) =>
            $copyWithoutAnnotations(
              event && typeof event === "object" && "clipboardData" in event ? event : null,
              editor,
              command === CUT_COMMAND,
              context.logger,
              copyLimitRef.current,
            ),
          COMMAND_PRIORITY_LOW,
        ),
      ),
      editor.registerCommand(
        SET_MARKER_SETTLE_SUSPENDED_COMMAND,
        (suspended) => {
          applyMarkerSettleSuspended(suspended);
          return true;
        },
        // LOW, matching the sibling host-dispatched `COMMIT_PENDING_MARKERS_COMMAND` below. This
        // command has exactly one handler, so priority decides nothing; CRITICAL is reserved in
        // this file for handlers that must beat Lexical's built-ins on NATIVE commands, and using
        // it here would imply a priority contest that does not exist.
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(
        FOCUS_COMMAND,
        () => {
          // Safeguard against a host that never resumed. Nothing is lost when that happens —
          // `getUsj` settles on read — but typed marker text stays literal on screen until the
          // user presses Enter, and no timer would ever heal it.
          //
          // FOCUS-THEN-WAIT. The editor regaining focus does not by itself mean the surface is
          // gone: a host's own commit path returns focus to the editor MID-SESSION, on purpose, to
          // apply what the user chose — the marker palette's commit-and-reopen commits the typed
          // marker and opens a replacement palette in one keystroke. Lifting on that focus settles
          // the document under a palette about to reappear, which is the failure the suspension
          // exists to prevent (measured: `\` `nd` `\` reopened the palette and an immediate lift
          // closed it).
          //
          // What separates the two is not the flag but HOW LONG the focus lasts. A legitimate
          // mid-session focus is brief: a replacement surface retakes focus within a few hundred
          // milliseconds (cancelling via BLUR), or the host resumes (cancelling via the suspension
          // change). A missed resume leaves the editor focused and nothing cancels anything.
          //
          // Lifting late is also safe, which is what makes the guess acceptable: a suspension only
          // protects a surface that HOLDS focus, and a settle can only steal focus that is
          // somewhere else. If the editor has held focus for this whole window, a settle has
          // nothing to take. The one case left is a surface that takes longer than the window to
          // grab focus; its blur settle then runs, which is the behaviour before any of this and
          // is now confined to that case.
          //
          // Deliberately NOT extended to KEY_DOWN or CLICK. Some keys do reach the editor while a
          // session is open, before the surface has focus — modifier and lock keys (Shift on the
          // way to `+`), `Dead`, and IME keys — and lifting on those would release the suspension
          // just before the blur settle it exists to hold.
          if (markerSettleSuspendedRef.current && blurredWhileSuspended) {
            cancelPendingSuspensionLift();
            pendingSuspensionLift = setTimeout(() => {
              pendingSuspensionLift = undefined;
              if (disposed || !markerSettleSuspendedRef.current) return;
              // Still focused after the whole window: nothing took focus back and the host never
              // resumed. Re-checked rather than assumed, because the window is long enough for
              // focus to have moved without a BLUR this handler saw.
              // `hasFocus()` as well as `activeElement`: a document keeps its `activeElement`
              // after focus leaves the whole iframe, so containment alone still reports "focused"
              // for an editor that no longer is — and the lift would fire on a suspension the host
              // is still legitimately holding from another frame.
              const root = editor.getRootElement();
              const doc = root?.ownerDocument;
              const active = doc?.activeElement;
              if (!root || !doc?.hasFocus()) return;
              if (!active || !(root === active || root.contains(active))) return;
              context.logger?.warn(
                "[MarkerEdit] marker settling has been suspended while the editor held focus for " +
                  `${SUSPENSION_LIFT_DELAY_MS}ms, so the suspension was lifted and held edits ` +
                  "settled. The host did not resume on one of its close paths.",
              );
              applyMarkerSettleSuspended(false);
            }, SUSPENSION_LIFT_DELAY_MS);
          }
          // Focus is a notification other plugins legitimately observe; never claim it.
          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(
        COMMIT_PENDING_MARKERS_COMMAND,
        () => {
          // While the app-placed-caret window is armed (a scrRef-sync yank or an undo/redo
          // restore), a forced pre-save commit carries no user intent over the restored content —
          // the same guard the BLUR handler below applies. The host's debounced PDP save dispatches
          // this ~700ms after an undo; resolving here would re-tokenize the explicitly-undone
          // literal behind the user's back (the caret has departed the literal — e.g. an ArrowUp
          // before the undo — so the caret-node exception below cannot protect it), re-settling it
          // with no user input. Leave the re-pended literal pending: it serializes as literal bytes
          // ParatextData parses, and the user's next in-editor gesture (click/keystroke) releases
          // the window so a genuine departure settles it.
          if (appPlacedCaret) return true;
          // See the command's doc comment. The rule is "resolve every pending marker"; the one
          // exception is the node the caret is in — kept pending so we never settle a marker the
          // user is still editing. Compute that exception only while the editor holds DOM focus:
          // a live mid-typing pause must not settle under the user, but an abandoned (blurred)
          // edit has no such node and settles fully. The window guard above already returned for
          // every app-placed caret, so a caret here is one the user placed: read it from the live
          // selection, falling back to `lastAnchorKey` when a cross-frame blur nulled the
          // selection (same fallback the BLUR handler uses).
          const rootElement = editor.getRootElement();
          const doc = rootElement?.ownerDocument;
          const hasFocus =
            !!rootElement && !!doc && doc.hasFocus() && rootElement.contains(doc.activeElement);
          let exceptKey: NodeKey | undefined;
          if (hasFocus) {
            const selection = $getSelection();
            // Focus, not anchor: the focus point is the caret's live end, so the exception is
            // the right node even when a range selection is extended backward.
            exceptKey = $isRangeSelection(selection) ? $caretCarrierKey(selection) : lastAnchorKey;
          }
          $settleWithoutOwnUndoEntry(() => $resolvePendingMarkers(context, exceptKey));
          return true;
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(
        SELECTION_CHANGE_COMMAND,
        () => {
          // CRITICAL: ahead of the caret guards, so the caret is still where the user put it.
          if (caretPlacedByApp || $hasUpdateTag(CURSOR_CHANGE_TAG)) return false;
          const selection = $getSelection();
          if ($isRangeSelection(selection)) userMoveAnchorKey = $caretCarrierKey(selection);
          return false;
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
      editor.registerCommand(
        APP_PLACED_CARET_COMMAND,
        () => {
          caretPlacedByApp = true;
          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(
        BLUR_COMMAND,
        () => {
          // Suspended by the host. While suspended we cannot tell the surface's own focus steal
          // from any other blur — another panel, alt-tab, closing the window — so every blur
          // settle is held until the host resumes, and those other blurs keep their pending set
          // until then. Settling here would commit dirty nodes, and Lexical re-asserts the DOM
          // selection on such a commit, focusing the root back out of whatever just took focus.
          // The caret's own node is already excepted below; this covers every OTHER pending node,
          // which is what actually produces that update.
          if (markerSettleSuspendedRef.current) {
            // The surface has taken focus. Recorded so the FOCUS_COMMAND safeguard can tell a
            // genuine return of focus from Lexical refocusing the root before the surface ever
            // had it — and it cancels a pending lift, because something taking focus is exactly
            // the evidence that the suspension is still doing its job. The `\` reopen lands here,
            // the replacement palette taking focus within a few hundred milliseconds.
            blurredWhileSuspended = true;
            cancelPendingSuspensionLift();
            return false;
          }
          // While the app-placed-caret window is armed (a scrRef-sync yank or an undo/redo
          // restore), focus loss carries no user intent over the restored content: clicking
          // ANOTHER PANEL right after an undo would otherwise re-settle the explicitly-undone
          // literal behind the user's back. The literal stays pending — it serializes as
          // literal bytes, which ParatextData parses — and the user's next in-editor gesture
          // (click or keystroke) releases the window so departure/blur settle normally again.
          if (appPlacedCaret) return false;
          // Focus loss resolves pending markers, with the same exception as the command above:
          // the node the caret is still parked in stays pending. Clicking a marker-menu item (or
          // any host overlay taking focus) blurs the editor while the caret still sits in the
          // menu's own literal `\...` trigger text; resolving THAT node here would re-tokenize
          // the literal into structure before the menu's apply can consume it (observed
          // corruption: `the wic\ked,` became an unknown-marker paragraph whose prefix glyph then
          // absorbed the "ked," remainder as phantom marker text). The caret's own node still
          // finishes later — via Enter or the caret moving away.
          //
          // A real cross-frame blur — clicking a renderer-overlay palette item outside the editor
          // iframe — can null Lexical's live selection before this handler runs, leaving no
          // selection to read the exception from. Falling back to `undefined` would resolve EVERY
          // pending, including the literal the palette is about to replace (the exact corruption
          // this guard prevents), so fall back to `lastAnchorKey` — the last committed caret node,
          // which the update listener preserves through null-selection commits.
          const selection = $getSelection();
          const anchorKey = $isRangeSelection(selection)
            ? $caretCarrierKey(selection)
            : lastAnchorKey;
          $settleWithoutOwnUndoEntry(() => $resolvePendingMarkers(context, anchorKey));
          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerUpdateListener(({ editorState, prevEditorState, tags }) => {
        const hasUserMoved =
          !caretPlacedByApp &&
          userMoveAnchorKey !== undefined &&
          userMoveAnchorKey !== lastCommitAnchorKey;
        const isAppPlacedMove = caretPlacedByApp || (tags.has(CURSOR_CHANGE_TAG) && !hasUserMoved);
        caretPlacedByApp = false;
        userMoveAnchorKey = undefined;
        context.splitExpected.current = false;
        context.wholeParaDeleteExpected?.clear();
        context.collapsedDeleteCaretParas?.clear();
        context.rebuildAttempted.clear();
        // Typing path: ScriptureReferencePlugin's async scrRef echo re-enters
        // `$moveCursorToVerseStart` and yanks the caret to the para/verse start in an update that
        // dispatches APP_PLACED_CARET_COMMAND ~90-190ms after a keystroke (timeline:
        // `\` lands, caret sits in the pending literal, then the caret is pulled
        // to the `\s1` glyph start). That is a PROGRAMMATIC cursor move, NOT a user caret departure,
        // so it must not update the tracked anchor nor queue resolution — otherwise the just-typed
        // literal is force-settled and the paragraph splits (`\p \` autosaved to disk). The popover
        // footnote editor has no ScriptureReferencePlugin, which is why it never raced in QA. This
        // FALSIFIES the "blur nulls the selection" hypothesis for the typing path: QA confirmed focus
        // never leaves the editor there; the cross-frame-blur null path is a separate, click-only
        // actor handled by the BLUR handler's lastAnchorKey fallback above.
        //
        // The signal marks only the yank commit itself; the runtime smoke proved a FOLLOW-ON unmarked
        // commit then resolves the pending. So mark the caret app-placed here and keep suppressing
        // resolution (below) until the user's next keystroke or mouse click clears the flag — not
        // just for this one commit.
        const anchorKey = editorState.read(() => {
          const selection = $getSelection();
          return $isRangeSelection(selection) ? $caretCarrierKey(selection) : undefined;
        });
        // "Did THIS commit move the caret to a different node" — tracked per commit (app-placed or
        // not) so the app-placed branch comparison below is never stale. NOT read from
        // prevEditorState inside this listener: entering another state's read() here taints
        // Lexical's active-state bookkeeping mid-commit and stalls the deferred resolution's
        // microtask (observed as departure settles never firing in jsdom — same frozen-state
        // hazard family as the frozen-state bugs documented below).
        //
        // Advanced only for a REAL selection — a null selection (a cross-frame blur onto a host
        // palette) is "don't know where the caret is", not a departure, exactly as lastAnchorKey
        // rules below. Advancing to undefined made the next CURSOR_CHANGE echo compare against
        // undefined, read as an app-placed caret move, and arm appPlacedCaret on a yank that
        // moved nothing — after which every settle path refused (including the host's pre-save
        // COMMIT_PENDING_MARKERS_COMMAND) until an in-editor gesture, and the pending literal
        // reached the file as raw bytes.
        const prevCommitAnchorKey = lastCommitAnchorKey;
        if (anchorKey !== undefined) lastCommitAnchorKey = anchorKey;
        if (tags.has(HISTORIC_TAG)) {
          // Undo/redo: Lexical restores this state via setEditorState, which never runs node
          // transforms — so a restored literal (an undone settle's `\nd …\nd*` bytes, a closed
          // span's `|attrs` text, a diverged glyph or attribute run) would never re-pend itself,
          // and caret departure would settle NOTHING, leaving it literal forever (reviving only
          // when typed inside). Re-derive the pend set from the restored bytes with a strictly
          // READ-ONLY scan: keys land in the plain pendingKeys Set, no node is mutated, so this
          // commit produces no history entry and the undo/redo stacks stay intact. A no-op when
          // another listener already brought the set current for this commit.
          ensurePendedDisplayOwnersCurrent(editor, editorState, tags);
          // The restored caret is app-placed (history put it there, not a fresh user gesture),
          // and a historic restore is NOT a departure: resolving now — or on any follow-on
          // bookkeeping commit — would re-settle the just-undone literal immediately, making
          // the undo look dead and burying the user's next undo under the re-settle (the undo
          // trap). Arm the same suppression window the scrRef yank uses; the user's next
          // keystroke or mouse click clears it, and the normal departure settle takes over.
          appPlacedCaret = true;
          // Keep the anchor fresh so the BLUR/Enter except-the-user's-node fallbacks and the
          // next departure comparison read the restored caret, not a pre-undo one.
          if (anchorKey !== undefined) lastAnchorKey = anchorKey;
          return;
        }
        if (isAnnotationOnly(tags, prevEditorState)) {
          // Setting or clearing an annotation is no caret move and no edit, so it neither arms the
          // idle clock nor departs anything. A mark wrap can re-key the node the caret is in, so
          // the anchor is still brought current.
          if (anchorKey !== undefined && !appPlacedCaret) lastAnchorKey = anchorKey;
          return;
        }
        if (isAppPlacedMove) {
          // Narrowing: arm the suppression window only when the app-placed commit
          // actually MOVED the caret to a different node — an app-placed yank. App-placed commits
          // that leave the anchor where it was (or carry no selection) are bookkeeping, not
          // yanks; arming on them re-opened the window after every echo cycle and, combined with
          // the mouse-only-clear residual, could freeze departure settling indefinitely.
          if (anchorKey !== undefined && anchorKey !== prevCommitAnchorKey) appPlacedCaret = true;
          return;
        }
        // Caret still sits where the scrRef sync parked it (no user input since): a follow-on move is
        // not a user departure, so don't advance the anchor or resolve anything.
        if (appPlacedCaret) return;
        // Keep the last REAL anchor when the selection goes null (a cross-frame blur clears the DOM
        // selection): a null selection is "don't know where the caret is", not a departure, so it
        // must not clobber the anchor the BLUR handler falls back to. Only an observed move to a real
        // selection advances it.
        if (anchorKey !== undefined) lastAnchorKey = anchorKey;
        // Every non-suppressed commit re-arms the idle settle clock: the pending set may have
        // just changed, and a commit is evidence of activity, so the full delay restarts from
        // here. (An empty pending set clears the timer instead — nothing to settle.) The
        // suppressed paths above — historic restores, CURSOR_CHANGE yanks, and any commit
        // inside the app-placed window — deliberately never arm: an idle settle needs a real
        // user gesture somewhere behind it.
        armIdleSettle();
        // PT9's debounced reformat completes a marker once the user moves on; our
        // deterministic equivalent resolves pendings the caret is no longer in, keyed off
        // every commit here rather than off SELECTION_CHANGE_COMMAND — Lexical's native
        // selectionchange dispatch is async (a browser/DOM event) and, in headless/test
        // environments especially, isn't guaranteed to fire promptly (or at all), while a
        // caret move IS a commit, so this listener never misses a departure. An absent
        // selection (no RangeSelection at all, e.g. before the editor has ever been
        // focused) is not evidence the caret left a pending node — only an *observed* move
        // to somewhere else counts, so pendings stay untouched until it's known where the
        // caret actually is.
        //
        // The resolution is deferred to a microtask and re-entered through a fresh
        // top-level editor.update(): this listener runs INSIDE $commitPendingUpdates,
        // after the just-committed state (and, in dev builds, its selection and node map)
        // is frozen. Mutating synchronously from here can execute against that frozen
        // state and throw — reachable in production because a commit can be force-flushed
        // MID-dispatch by any SELECTION_CHANGE handler calling editor.read() (e.g.
        // OnSelectionChangePlugin), leaving this listener's dispatch to short-circuit into
        // the committed state (the frozen-state bugs documented above). The microtask runs before any further
        // input event, so completion stays deterministic. (Not editor.update() directly in
        // the listener — that nests a queued update mid-commit; see the repo rule.)
        //
        // Termination guarantee: resolving a pending key ALWAYS deletes it from
        // `pendingKeys` first, then requests a Tier 2 rebuild. The rebuild either (a)
        // makes real progress — producing a structurally different paragraph, whose new
        // nodes may re-add a key, but that is genuine forward motion, not a cycle — or (b)
        // is a fixed point, in which case `$rebuildParas` refuses and mutates nothing, so
        // the deferred update commits nothing, this listener doesn't fire again, and
        // nothing re-queues. Either way `pendingKeys` cannot grow without a corresponding
        // structural change, so the resolve/rebuild cascade terminates. (An earlier
        // version claimed the set shrinks monotonically; that was false — the fixed-point
        // refusal is the real guarantee.)
        //
        // Gate on THIS commit's real anchor (`anchorKey`), not the preserved `lastAnchorKey`: a
        // null-selection commit (anchorKey === undefined) is not an observed departure, so it queues
        // nothing even though lastAnchorKey still points at the user's node. The BLUR handler, not
        // this deferred path, does the final sweep when focus is genuinely lost.
        if (resolveQueued || anchorKey === undefined) return;
        // The same shield the settle applies: the caret beside a pend in one run of content text
        // (a mark cuts content into several nodes) has not departed it.
        const shielded = editorState.read(() => $exceptKeysAround(anchorKey));
        if (![...context.pendingKeys].some((key) => !shielded.has(key))) return;
        resolveQueued = true;
        queueMicrotask(() => {
          resolveQueued = false;
          if (disposed) return;
          // Suspended by the host. This clock is keyed off every COMMIT, not off a user gesture
          // (see the note above on why it watches commits rather than SELECTION_CHANGE), so a
          // commit the host or a display-run sync makes while its surface is open would otherwise
          // settle underneath it — the very update whose focus side effect the suspension exists
          // to prevent. Guarded HERE rather than where the microtask is queued, because a suspend
          // can land in the gap between the two: the host suspends in its trigger keydown, and a
          // commit from that same keystroke can already have queued this. A queue-time guard as
          // well would only avoid scheduling a microtask that this line discards, which no test
          // can tell apart from scheduling it.
          if (markerSettleSuspendedRef.current) return;
          if (settleCascadeExceeded()) return;
          // lastAnchorKey is re-read here: if further commits landed before this microtask,
          // the freshest anchor wins (never except a node the caret has already left).
          settlePendingNow(lastAnchorKey);
        });
      }),
    );
    return () => {
      disposed = true;
      if (idleSettleTimer !== undefined) clearTimeout(idleSettleTimer);
      idleSettleTimer = undefined;
      cancelPendingSuspensionLift();
      unregisterPended();
      unregister();
      contextRef.current = undefined;
    };
    // Keyed on STABLE values only: `editor`, and the two booleans that decide which listeners are
    // registered. viewOptions/getMarker/logger are deliberately excluded — they are wiring,
    // refreshed onto the persistent context by the effect above, and listing them here would tear
    // the engine down and reset the app-placed-caret window on every identity-only re-render (the
    // undo re-settle bug documented on `contextRef`). A genuine mode change (editable⇄non-editable,
    // or whitespace on/off) flips one of the booleans and re-registers as before.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, isEnabled, isStandardView]);

  return null;
}
