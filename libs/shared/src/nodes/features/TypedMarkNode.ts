/**
 * Adapted from https://github.com/facebook/lexical/blob/92c47217244f9d3c22a59728633fb41a10420724/packages/lexical-mark/src/MarkNode.ts
 * This adaption allows for different types of marks while still only requiring one mark to enclose
 * a selection.
 */

import { annotationKey } from "./displayAnnotations.state.js";
import { assertSafeKey } from "@eten-tech-foundation/scripture-utilities";
import { addClassNamesToElement, removeClassNamesFromElement } from "@lexical/utils";
import type {
  BaseSelection,
  EditorConfig,
  EditorThemeClasses,
  LexicalEditor,
  LexicalNode,
  LexicalUpdateJSON,
  NodeKey,
  RangeSelection,
  SerializedElementNode,
  SerializedLexicalNode,
  Spread,
} from "lexical";
import {
  $applyNodeReplacement,
  $getEditor,
  $getNodeByKey,
  $isRangeSelection,
  ElementNode,
} from "lexical";

export interface TypedIDs {
  [type: string]: string[];
}

/**
 * DOM mouse event type.
 * @public
 */
export type DomMouseEvent = globalThis.MouseEvent;

/**
 * A callback function type for handling click events.
 *
 * @param event - The native DOM mouse event containing event details.
 * @param type - The type of the associated annotation.
 * @param id - The ID of the associated annotation.
 * @param textContent - The text content that was annotated when the click occurred.
 *
 * @public
 */
export type TypedMarkOnClick = (
  event: DomMouseEvent,
  type: string,
  id: string,
  textContent: string,
) => void;

export interface TypedOnClicks {
  [type: string]: { [id: string]: TypedMarkOnClick };
}

/**
 * Typed mark removal cause types.
 * @public
 */
export type TypedMarkRemovalCause = "removed" | "destroyed";

/**
 * A callback function type for handling removal events.
 *
 * @param type - The type of the associated annotation.
 * @param id - The ID of the associated annotation.
 * @param cause - The cause of the removal.
 * @param textContent - The text content that was annotated when the removal occurred.
 *
 * @public
 */
export type TypedMarkOnRemove = (
  type: string,
  id: string,
  cause: TypedMarkRemovalCause,
  textContent: string,
) => void;

export interface TypedOnRemoves {
  [type: string]: { [id: string]: TypedMarkOnRemove };
}

/**
 * A callback function type for handling mouse-enter events on annotated marks.
 *
 * Fires once when the cursor enters the rendered `<mark>` element. Uses native `mouseenter`
 * semantics (no bubbling, no re-fire as cursor crosses inner text-node boundaries).
 *
 * @public
 */
export type TypedMarkOnMouseEnter = (
  event: DomMouseEvent,
  type: string,
  id: string,
  textContent: string,
) => void;

export interface TypedOnMouseEnters {
  [type: string]: { [id: string]: TypedMarkOnMouseEnter };
}

/**
 * A callback function type for handling mouse-leave events on annotated marks.
 *
 * Fires once when the cursor leaves the rendered `<mark>` element. Uses native `mouseleave`
 * semantics (no bubbling).
 *
 * @public
 */
export type TypedMarkOnMouseLeave = (
  event: DomMouseEvent,
  type: string,
  id: string,
  textContent: string,
) => void;

export interface TypedOnMouseLeaves {
  [type: string]: { [id: string]: TypedMarkOnMouseLeave };
}

export type SerializedTypedMarkNode = Spread<
  {
    typedIDs: TypedIDs;
  },
  SerializedElementNode
>;

const NO_IDS: TypedIDs = Object.freeze({});
const NO_ON_CLICKS: TypedOnClicks = Object.freeze({});
const NO_ON_REMOVES: TypedOnRemoves = Object.freeze({});
const NO_ON_MOUSE_ENTERS: TypedOnMouseEnters = Object.freeze({});
const NO_ON_MOUSE_LEAVES: TypedOnMouseLeaves = Object.freeze({});
const TYPED_MARK_VERSION = 1;

const typedOnClickRegistry = new Map<NodeKey, TypedOnClicks>();
const typedOnRemoveRegistry = new Map<NodeKey, TypedOnRemoves>();
const typedOnMouseEnterRegistry = new Map<NodeKey, TypedOnMouseEnters>();
const typedOnMouseLeaveRegistry = new Map<NodeKey, TypedOnMouseLeaves>();

/** Per editor a reporter listens to, the `type`/`id` pairs whose `onRemove` a mark has called
 * since the last take. An editor nobody listens to has no entry, so nothing piles up for it. */
const removalReports = new WeakMap<LexicalEditor, [type: string, id: string][]>();

/** Per editor a reporter listens to, the marks that have reported each `type`/`id`'s removal since
 * it was last set (by {@link removalKey}). An undo brings a mark back under its own key, so a mark
 * found here has already told the host and stays quiet the next time it goes. */
const reportedMarks = new WeakMap<LexicalEditor, Map<string, Set<NodeKey>>>();

/** Per editor a reporter listens to, the marks whose `remove()` ran since the last take. */
const removedMarks = new WeakMap<LexicalEditor, Set<NodeKey>>();

/**
 * Start recording the `type`/`id` pairs whose `onRemove` a mark of `editor` calls, for
 * {@link takeTypedMarkRemovalReports}. Returns the function that stops it and drops what was not
 * taken. One reporter per editor: a second call restarts the record.
 */
export function listenForTypedMarkRemovalReports(editor: LexicalEditor): () => void {
  removalReports.set(editor, []);
  reportedMarks.set(editor, new Map());
  removedMarks.set(editor, new Set());
  return () => {
    removalReports.delete(editor);
    reportedMarks.delete(editor);
    removedMarks.delete(editor);
  };
}

/**
 * The marks of `editor` whose `remove()` has run since the last take, so a reporter can tell them
 * from a mark Lexical dropped without calling it (an emptied mark a selection delete takes away, a
 * mark inside a removed element). Each of these has made its own report, or was told not to (a
 * merge or a rebuild handing its ids on to another mark). Clears the set. Empty unless
 * {@link listenForTypedMarkRemovalReports} is recording for `editor`.
 */
export function takeRemovedTypedMarks(editor: LexicalEditor): Set<NodeKey> {
  const taken = removedMarks.get(editor);
  if (!taken) return new Set();
  removedMarks.set(editor, new Set());
  return taken;
}

/**
 * The `type`/`id` pairs whose `onRemove` a mark of `editor` has called since the last take, so a
 * reporter that runs after the commit knows the host has already heard of them. Clears the list.
 * Empty unless {@link listenForTypedMarkRemovalReports} is recording for `editor`.
 */
export function takeTypedMarkRemovalReports(editor: LexicalEditor): [type: string, id: string][] {
  const taken = removalReports.get(editor);
  if (!taken) return [];
  removalReports.set(editor, []);
  return taken;
}

/** Per editor, the `type`/`id` pairs whose removal no mark reports any more. */
const silencedRemovals = new WeakMap<LexicalEditor, Set<string>>();

/**
 * Stop, or resume, every mark of `editor` reporting the removal of `type`/`id`. A reporter that has
 * already told the host an annotation is gone silences it, so a mark an undo brings back cannot
 * report it a second time. Resuming starts a new lifecycle, in which every mark may report once
 * again.
 */
export function setTypedMarkRemovalSilenced(
  editor: LexicalEditor,
  type: string,
  id: string,
  silenced: boolean,
): void {
  let keys = silencedRemovals.get(editor);
  if (silenced) {
    if (!keys) silencedRemovals.set(editor, (keys = new Set()));
    keys.add(annotationKey(type, id));
  } else {
    keys?.delete(annotationKey(type, id));
    reportedMarks.get(editor)?.delete(annotationKey(type, id));
  }
}

/** Resume reporting every silenced removal in `editor`. */
export function clearTypedMarkRemovalSilences(editor: LexicalEditor): void {
  silencedRemovals.delete(editor);
  reportedMarks.get(editor)?.clear();
}

/**
 * Claim the report of `type`/`id`'s removal by the mark `key`, for a mark that left the document
 * without `remove()` running and so cannot make it.
 *
 * @returns `false` when the host has already heard of this removal, so it is not to be reported.
 */
export function claimTypedMarkRemovalReport(
  editor: LexicalEditor,
  key: NodeKey,
  type: string,
  id: string,
): boolean {
  const annotation = annotationKey(type, id);
  const reportedHere = reportedMarks.get(editor);
  if (silencedRemovals.get(editor)?.has(annotation) || reportedHere?.get(annotation)?.has(key))
    return false;
  if (reportedHere) {
    const marks = reportedHere.get(annotation) ?? new Set();
    marks.add(key);
    reportedHere.set(annotation, marks);
  }
  return true;
}

/** Drop the callback for `type`/`id` from `registry`'s entry for `key`. */
function dropRegisteredCallback<T>(
  registry: Map<NodeKey, { [type: string]: { [id: string]: T } }>,
  key: NodeKey,
  type: string,
  id: string,
): void {
  const entry = registry.get(key);
  const typeCallbacks = entry?.[type];
  if (!entry || !typeCallbacks || !(id in typeCallbacks)) return;
  const remaining = omitRecordKey(typeCallbacks, id);
  const next =
    Object.keys(remaining).length > 0
      ? { ...entry, [type]: remaining }
      : omitRecordKey(entry, type);
  if (Object.keys(next).length > 0) registry.set(key, next);
  else registry.delete(key);
}

/**
 * Drop mark `key`'s callbacks for `type`/`id`, as `remove()` drops a mark's callbacks, for a mark
 * that left the document without `remove()` running.
 */
export function forgetTypedMarkCallbacks(key: NodeKey, type: string, id: string): void {
  dropRegisteredCallback(typedOnClickRegistry, key, type, id);
  dropRegisteredCallback(typedOnRemoveRegistry, key, type, id);
  dropRegisteredCallback(typedOnMouseEnterRegistry, key, type, id);
  dropRegisteredCallback(typedOnMouseLeaveRegistry, key, type, id);
}

export class TypedMarkNode extends ElementNode {
  __typedIDs: TypedIDs;
  __typedOnClicks?: TypedOnClicks;
  __typedOnRemoves?: TypedOnRemoves;
  __typedOnMouseEnters?: TypedOnMouseEnters;
  __typedOnMouseLeaves?: TypedOnMouseLeaves;
  __suppressOnRemoveCallbacks?: boolean;

  constructor(
    typedIds: TypedIDs = NO_IDS,
    typedOnClicks?: TypedOnClicks,
    typedOnRemoves?: TypedOnRemoves,
    typedOnMouseEnters?: TypedOnMouseEnters,
    typedOnMouseLeaves?: TypedOnMouseLeaves,
    key?: NodeKey,
  ) {
    super(key);
    this.__typedIDs = cloneTypedIDs(typedIds);
    this.__typedOnClicks = cloneTypedOnClicks(typedOnClicks);
    this.__typedOnRemoves = cloneTypedOnRemoves(typedOnRemoves);
    this.__typedOnMouseEnters = cloneTypedOnMouseEnters(typedOnMouseEnters);
    this.__typedOnMouseLeaves = cloneTypedOnMouseLeaves(typedOnMouseLeaves);
    this.pruneTypedOnClicks();
    this.pruneTypedOnRemoves();
    this.pruneTypedOnMouseEnters();
    this.pruneTypedOnMouseLeaves();
    this.syncTypedOnClicksToRegistry();
    this.syncTypedOnRemovesToRegistry();
    this.syncTypedOnMouseEntersToRegistry();
    this.syncTypedOnMouseLeavesToRegistry();
  }

  static override getType(): string {
    return "typed-mark";
  }

  static override clone(node: TypedMarkNode): TypedMarkNode {
    const __typedIDs = cloneTypedIDs(node.__typedIDs);
    const __typedOnClicks = cloneTypedOnClicks(node.__typedOnClicks);
    const __typedOnRemoves = cloneTypedOnRemoves(node.__typedOnRemoves);
    const __typedOnMouseEnters = cloneTypedOnMouseEnters(node.__typedOnMouseEnters);
    const __typedOnMouseLeaves = cloneTypedOnMouseLeaves(node.__typedOnMouseLeaves);
    return new TypedMarkNode(
      __typedIDs,
      __typedOnClicks,
      __typedOnRemoves,
      __typedOnMouseEnters,
      __typedOnMouseLeaves,
      node.__key,
    );
  }

  static override importDOM(): null {
    return null;
  }

  static override importJSON(serializedNode: SerializedTypedMarkNode): TypedMarkNode {
    return $createTypedMarkNode().updateFromJSON(serializedNode);
  }

  override exportJSON(): SerializedTypedMarkNode {
    return {
      ...super.exportJSON(),
      type: this.getType(),
      typedIDs: this.getTypedIDs(),
      version: TYPED_MARK_VERSION,
    };
  }

  override createDOM(config: EditorConfig, editor: LexicalEditor): HTMLElement {
    const element = document.createElement("mark");
    addClassNamesToElement(element, ...typedMarkClassNames(config.theme, this.__typedIDs));
    // Fresh listeners per element, stored nowhere on the node: a node object the reconciler has
    // frozen (every node it has committed, DOM created for it or not) can need a new element
    // later — an undo brings back a mark whose element went with its removal — and the handlers
    // find the mark's current callbacks by key at event time anyway.
    element.addEventListener("click", (event: DomMouseEvent) => this.handleDOMClick(event, editor));
    element.addEventListener("mouseenter", (event: DomMouseEvent) =>
      this.handleDOMMouseEnter(event, editor),
    );
    element.addEventListener("mouseleave", (event: DomMouseEvent) =>
      this.handleDOMMouseLeave(event, editor),
    );
    return element;
  }

  override updateDOM(prevNode: TypedMarkNode, element: HTMLElement, config: EditorConfig): boolean {
    const types = new Set([
      ...Object.keys(prevNode.__typedIDs ?? {}),
      ...Object.keys(this.__typedIDs ?? {}),
    ]);

    for (const type of types) {
      const prevIDs = prevNode.__typedIDs[type] ?? [];
      const nextIDs = this.__typedIDs[type] ?? [];
      const prevIDsCount = prevIDs.length;
      const nextIDsCount = nextIDs.length;
      const markTheme = getTypedClassName(config.theme.typedMark, type);
      const overlapTheme = getTypedClassName(config.theme.typedMarkOverlap, type);

      if (prevIDsCount !== nextIDsCount) {
        if (prevIDsCount === 0) {
          if (nextIDsCount === 1) addClassNamesToElement(element, markTheme);
        } else if (nextIDsCount === 0) {
          removeClassNamesFromElement(element, markTheme);
        }

        if (prevIDsCount === 1) {
          if (nextIDsCount === 2) addClassNamesToElement(element, overlapTheme);
        } else if (nextIDsCount === 1) {
          removeClassNamesFromElement(element, overlapTheme);
        }
      }

      const prevIDsSet = new Set(prevIDs);
      const nextIDsSet = new Set(nextIDs);

      for (const id of prevIDs) {
        if (!nextIDsSet.has(id)) {
          removeClassNamesFromElement(element, getTypedClassName("annotationId", id));
        }
      }

      for (const id of nextIDs) {
        if (!prevIDsSet.has(id)) {
          addClassNamesToElement(element, getTypedClassName("annotationId", id));
        }
      }
    }

    return false;
  }

  override updateFromJSON(serializedNode: LexicalUpdateJSON<SerializedTypedMarkNode>): this {
    return super.updateFromJSON(serializedNode).setTypedIDs(serializedNode.typedIDs);
  }

  hasID(type: string, id: string): boolean {
    const typedIDs = this.getTypedIDs();
    const ids = typedIDs[type];
    if (!ids) return false;

    for (const existingId of ids) {
      if (id === existingId) {
        return true;
      }
    }
    return false;
  }

  getTypedIDs(): TypedIDs {
    const self = this.getLatest();
    return $isTypedMarkNode(self) ? self.__typedIDs : {};
  }

  setTypedIDs(ids: TypedIDs): this {
    const self = this.getWritable();
    const previousIDs = cloneTypedIDs(self.__typedIDs);
    self.__typedIDs = cloneTypedIDs(ids);
    self.dispatchRemovedIDs(previousIDs, self.__typedIDs, "removed");
    self.pruneTypedOnClicks();
    self.pruneTypedOnRemoves();
    self.pruneTypedOnMouseEnters();
    self.pruneTypedOnMouseLeaves();
    self.syncTypedOnClicksToRegistry();
    self.syncTypedOnRemovesToRegistry();
    self.syncTypedOnMouseEntersToRegistry();
    self.syncTypedOnMouseLeavesToRegistry();
    const mergedNode = self.mergeWithAdjacentTypedMarks();
    if (mergedNode.hasNoIDsForEveryType() && mergedNode.getParent() !== null)
      $unwrapTypedMarkNode(mergedNode);
    return mergedNode;
  }

  setTypedOnClicks(typedOnClicks: TypedOnClicks): this {
    const self = this.getWritable();
    self.__typedOnClicks = cloneTypedOnClicks(typedOnClicks);
    self.pruneTypedOnClicks();
    self.syncTypedOnClicksToRegistry();
    return self;
  }

  getTypedOnClicks(): TypedOnClicks {
    const self = this.getLatest();
    if (!$isTypedMarkNode(self)) return {};
    const stored = typedOnClickRegistry.get(self.getKey());
    return stored ?? {};
  }

  setTypedOnRemoves(typedOnRemoves: TypedOnRemoves): this {
    const self = this.getWritable();
    self.__typedOnRemoves = cloneTypedOnRemoves(typedOnRemoves);
    self.pruneTypedOnRemoves();
    self.syncTypedOnRemovesToRegistry();
    return self;
  }

  getTypedOnRemoves(): TypedOnRemoves {
    const self = this.getLatest();
    if (!$isTypedMarkNode(self)) return {};
    const stored = typedOnRemoveRegistry.get(self.getKey());
    return stored ?? {};
  }

  setTypedOnMouseEnters(typedOnMouseEnters: TypedOnMouseEnters): this {
    const self = this.getWritable();
    self.__typedOnMouseEnters = cloneTypedOnMouseEnters(typedOnMouseEnters);
    self.pruneTypedOnMouseEnters();
    self.syncTypedOnMouseEntersToRegistry();
    return self;
  }

  getTypedOnMouseEnters(): TypedOnMouseEnters {
    const self = this.getLatest();
    if (!$isTypedMarkNode(self)) return {};
    const stored = typedOnMouseEnterRegistry.get(self.getKey());
    return stored ?? {};
  }

  setTypedOnMouseLeaves(typedOnMouseLeaves: TypedOnMouseLeaves): this {
    const self = this.getWritable();
    self.__typedOnMouseLeaves = cloneTypedOnMouseLeaves(typedOnMouseLeaves);
    self.pruneTypedOnMouseLeaves();
    self.syncTypedOnMouseLeavesToRegistry();
    return self;
  }

  getTypedOnMouseLeaves(): TypedOnMouseLeaves {
    const self = this.getLatest();
    if (!$isTypedMarkNode(self)) return {};
    const stored = typedOnMouseLeaveRegistry.get(self.getKey());
    return stored ?? {};
  }

  addID(
    type: string,
    id: string,
    onClick?: TypedMarkOnClick,
    onRemove?: TypedMarkOnRemove,
    onMouseEnter?: TypedMarkOnMouseEnter,
    onMouseLeave?: TypedMarkOnMouseLeave,
  ): void {
    const self = this.getWritable();
    if (!$isTypedMarkNode(self)) return;

    assertSafeKey(type);
    assertSafeKey(id);

    let ids = self.__typedIDs[type];
    if (!ids) {
      ids = [];
      self.__typedIDs[type] = ids;
    }
    for (const existingId of ids) {
      if (id === existingId) {
        if (onClick) self.setOnClickFor(type, id, onClick);
        if (onRemove) self.setOnRemoveFor(type, id, onRemove);
        if (onMouseEnter) self.setOnMouseEnterFor(type, id, onMouseEnter);
        if (onMouseLeave) self.setOnMouseLeaveFor(type, id, onMouseLeave);
        return;
      }
    }
    ids.push(id);
    if (onClick) self.setOnClickFor(type, id, onClick);
    if (onRemove) self.setOnRemoveFor(type, id, onRemove);
    if (onMouseEnter) self.setOnMouseEnterFor(type, id, onMouseEnter);
    if (onMouseLeave) self.setOnMouseLeaveFor(type, id, onMouseLeave);
  }

  deleteID(type: string, id: string): void {
    const self = this.getWritable();
    if (!$isTypedMarkNode(self)) return;

    const ids = self.__typedIDs[type];
    if (!ids || ids.length === 0) return;

    for (let i = 0; i < ids.length; i++) {
      if (id === ids[i]) {
        ids.splice(i, 1);
        self.invokeOnRemove(type, id, "removed");
        break;
      }
    }

    self.removeOnClickFor(type, id);
    self.removeOnRemoveFor(type, id);
    self.removeOnMouseEnterFor(type, id);
    self.removeOnMouseLeaveFor(type, id);
    self.pruneTypedOnClicks();
    self.pruneTypedOnRemoves();
    self.pruneTypedOnMouseEnters();
    self.pruneTypedOnMouseLeaves();
    const mergedNode = self.mergeWithAdjacentTypedMarks();
    if (mergedNode.hasNoIDsForEveryType() && mergedNode.getParent() !== null)
      $unwrapTypedMarkNode(mergedNode);
  }

  hasNoIDsForEveryType(): boolean {
    return Object.values(this.getTypedIDs()).every((ids) => ids === undefined || ids.length === 0);
  }

  override insertNewAfter(_selection: RangeSelection, restoreSelection = true): null | ElementNode {
    const node = $createTypedMarkNode(
      this.__typedIDs,
      this.getTypedOnClicks(),
      this.getTypedOnRemoves(),
      this.getTypedOnMouseEnters(),
      this.getTypedOnMouseLeaves(),
    );
    this.insertAfter(node, restoreSelection);
    return node;
  }

  override canInsertTextBefore(): false {
    return false;
  }

  override canInsertTextAfter(): false {
    return false;
  }

  override canBeEmpty(): false {
    return false;
  }

  override isInline(): true {
    return true;
  }

  override extractWithChild(
    _child: LexicalNode,
    selection: BaseSelection,
    destination: "clone" | "html",
  ): boolean {
    if (!$isRangeSelection(selection) || destination === "html") {
      return false;
    }
    const anchor = selection.anchor;
    const focus = selection.focus;
    const anchorNode = anchor.getNode();
    const focusNode = focus.getNode();
    const isBackward = selection.isBackward();
    const selectionLength = isBackward
      ? anchor.offset - focus.offset
      : focus.offset - anchor.offset;
    return (
      this.isParentOf(anchorNode) &&
      this.isParentOf(focusNode) &&
      this.getTextContent().length === selectionLength
    );
  }

  /**
   * Keeps the mark out of every copy, so a paste never carries annotations; its children travel in
   * its place. Lexical asks with `"clone"` when it builds the `application/x-lexical-editor`
   * clipboard payload and with `"html"` when it exports HTML, so both answer the same.
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- both destinations answer the same; the parameter keeps Lexical's signature so a caller can still pass one
  override excludeFromCopy(_destination: "clone" | "html"): boolean {
    return true;
  }

  override remove(preserveEmptyParent?: boolean): void {
    const self = this.getWritable();
    const typedIDs = this.getTypedIDs();
    removedMarks.get($getEditor())?.add(self.getKey());
    if (self.__suppressOnRemoveCallbacks) {
      self.__suppressOnRemoveCallbacks = undefined;
    } else {
      self.dispatchOnRemoveForTypedIDs(typedIDs, "destroyed");
    }

    typedOnClickRegistry.delete(self.getKey());
    typedOnRemoveRegistry.delete(self.getKey());
    typedOnMouseEnterRegistry.delete(self.getKey());
    typedOnMouseLeaveRegistry.delete(self.getKey());
    self.__typedOnClicks = undefined;
    self.__typedOnRemoves = undefined;
    self.__typedOnMouseEnters = undefined;
    self.__typedOnMouseLeaves = undefined;

    super.remove.call(self, preserveEmptyParent);
  }

  private handleDOMClick(event: DomMouseEvent, editor: LexicalEditor): void {
    const typedOnClicks = typedOnClickRegistry.get(this.getKey());
    if (!typedOnClicks) return;

    const callbacks: [TypedMarkOnClick, string, string][] = [];
    for (const [type, callbacksById] of Object.entries(typedOnClicks)) {
      for (const [id, callback] of Object.entries(callbacksById)) {
        if (callback) callbacks.push([callback, type, id]);
      }
    }

    if (callbacks.length === 0) return;

    const textContent = editor.read(() => this.getTextContent());
    for (const [callback, type, id] of callbacks) {
      callback(event, type, id, textContent);
    }
  }

  private handleDOMMouseEnter(event: DomMouseEvent, editor: LexicalEditor): void {
    const typedOnMouseEnters = typedOnMouseEnterRegistry.get(this.getKey());
    if (!typedOnMouseEnters) return;

    const callbacks: [TypedMarkOnMouseEnter, string, string][] = [];
    for (const [type, callbacksById] of Object.entries(typedOnMouseEnters)) {
      for (const [id, callback] of Object.entries(callbacksById)) {
        if (callback) callbacks.push([callback, type, id]);
      }
    }

    if (callbacks.length === 0) return;

    const textContent = editor.read(() => this.getTextContent());
    for (const [callback, type, id] of callbacks) {
      callback(event, type, id, textContent);
    }
  }

  private handleDOMMouseLeave(event: DomMouseEvent, editor: LexicalEditor): void {
    const typedOnMouseLeaves = typedOnMouseLeaveRegistry.get(this.getKey());
    if (!typedOnMouseLeaves) return;

    const callbacks: [TypedMarkOnMouseLeave, string, string][] = [];
    for (const [type, callbacksById] of Object.entries(typedOnMouseLeaves)) {
      for (const [id, callback] of Object.entries(callbacksById)) {
        if (callback) callbacks.push([callback, type, id]);
      }
    }

    if (callbacks.length === 0) return;

    const textContent = editor.read(() => this.getTextContent());
    for (const [callback, type, id] of callbacks) {
      callback(event, type, id, textContent);
    }
  }

  private ensureOnClickMapMutable(): TypedOnClicks {
    if (this.__typedOnClicks === undefined || this.__typedOnClicks === NO_ON_CLICKS) {
      const existing = typedOnClickRegistry.get(this.getKey());
      this.__typedOnClicks = existing ?? {};
    }
    return this.__typedOnClicks;
  }

  private syncTypedOnClicksToRegistry(): void {
    if (!this.__typedOnClicks || Object.keys(this.__typedOnClicks).length === 0) {
      typedOnClickRegistry.delete(this.getKey());
      if (this.__typedOnClicks && Object.keys(this.__typedOnClicks).length === 0) {
        this.__typedOnClicks = undefined;
      }
      return;
    }
    typedOnClickRegistry.set(this.getKey(), this.__typedOnClicks);
  }

  private setOnClickFor(type: string, id: string, onClick: TypedMarkOnClick): void {
    assertSafeKey(type);
    assertSafeKey(id);

    const callbacks = this.ensureOnClickMapMutable();
    const typeCallbacks = callbacks[type] ?? (callbacks[type] = {});
    typeCallbacks[id] = onClick;
    this.syncTypedOnClicksToRegistry();
  }

  private removeOnClickFor(type: string, id: string): void {
    if (!this.__typedOnClicks) return;
    const typeCallbacks = this.__typedOnClicks[type];
    if (!typeCallbacks) return;

    const updatedTypeCallbacks = omitRecordKey(typeCallbacks, id);
    const hasRemainingCallbacks = Object.keys(updatedTypeCallbacks).length > 0;

    if (hasRemainingCallbacks) {
      this.__typedOnClicks = {
        ...this.__typedOnClicks,
        [type]: updatedTypeCallbacks,
      };
    } else {
      const remainingCallbacks = omitRecordKey(this.__typedOnClicks, type);
      this.__typedOnClicks =
        Object.keys(remainingCallbacks).length > 0 ? remainingCallbacks : undefined;
    }

    this.syncTypedOnClicksToRegistry();
  }

  private pruneTypedOnClicks(): void {
    if (!this.__typedOnClicks || this.__typedOnClicks === NO_ON_CLICKS) {
      this.__typedOnClicks = undefined;
      this.syncTypedOnClicksToRegistry();
      return;
    }

    const nextTypedOnClicks: TypedOnClicks = {};

    for (const [type, callbacks] of Object.entries(this.__typedOnClicks)) {
      const ids = this.__typedIDs[type];
      if (!ids || ids.length === 0) {
        continue;
      }
      const idSet = new Set(ids);
      const filteredCallbacks: { [id: string]: TypedMarkOnClick } = {};
      for (const [id, callback] of Object.entries(callbacks)) {
        if (idSet.has(id)) {
          filteredCallbacks[id] = callback;
        }
      }
      if (Object.keys(filteredCallbacks).length > 0) {
        nextTypedOnClicks[type] = filteredCallbacks;
      }
    }

    this.__typedOnClicks =
      Object.keys(nextTypedOnClicks).length > 0 ? nextTypedOnClicks : undefined;
    this.syncTypedOnClicksToRegistry();
  }

  private ensureOnRemoveMapMutable(): TypedOnRemoves {
    if (this.__typedOnRemoves === undefined || this.__typedOnRemoves === NO_ON_REMOVES) {
      const existing = typedOnRemoveRegistry.get(this.getKey());
      this.__typedOnRemoves = existing ?? {};
    }
    return this.__typedOnRemoves;
  }

  private syncTypedOnRemovesToRegistry(): void {
    if (!this.__typedOnRemoves || Object.keys(this.__typedOnRemoves).length === 0) {
      typedOnRemoveRegistry.delete(this.getKey());
      if (this.__typedOnRemoves && Object.keys(this.__typedOnRemoves).length === 0) {
        this.__typedOnRemoves = undefined;
      }
      return;
    }
    typedOnRemoveRegistry.set(this.getKey(), this.__typedOnRemoves);
  }

  private setOnRemoveFor(type: string, id: string, onRemove: TypedMarkOnRemove): void {
    assertSafeKey(type);
    assertSafeKey(id);

    const callbacks = this.ensureOnRemoveMapMutable();
    const typeCallbacks = callbacks[type] ?? (callbacks[type] = {});
    typeCallbacks[id] = onRemove;
    this.syncTypedOnRemovesToRegistry();
  }

  private removeOnRemoveFor(type: string, id: string): void {
    if (!this.__typedOnRemoves) return;
    const typeCallbacks = this.__typedOnRemoves[type];
    if (!typeCallbacks) return;

    const updatedTypeCallbacks = omitRecordKey(typeCallbacks, id);
    const hasRemainingCallbacks = Object.keys(updatedTypeCallbacks).length > 0;
    if (hasRemainingCallbacks) {
      this.__typedOnRemoves = {
        ...this.__typedOnRemoves,
        [type]: updatedTypeCallbacks,
      };
    } else {
      const remainingCallbacks = omitRecordKey(this.__typedOnRemoves, type);
      this.__typedOnRemoves =
        Object.keys(remainingCallbacks).length > 0 ? remainingCallbacks : undefined;
    }

    this.syncTypedOnRemovesToRegistry();
  }

  private pruneTypedOnRemoves(): void {
    if (!this.__typedOnRemoves || this.__typedOnRemoves === NO_ON_REMOVES) {
      this.__typedOnRemoves = undefined;
      this.syncTypedOnRemovesToRegistry();
      return;
    }

    const nextTypedOnRemoves: TypedOnRemoves = {};
    for (const [type, callbacks] of Object.entries(this.__typedOnRemoves)) {
      const ids = this.__typedIDs[type];
      if (!ids || ids.length === 0) continue;

      const idSet = new Set(ids);
      const filteredCallbacks: { [id: string]: TypedMarkOnRemove } = {};
      for (const [id, callback] of Object.entries(callbacks)) {
        if (idSet.has(id)) filteredCallbacks[id] = callback;
      }
      if (Object.keys(filteredCallbacks).length > 0) {
        nextTypedOnRemoves[type] = filteredCallbacks;
      }
    }

    this.__typedOnRemoves =
      Object.keys(nextTypedOnRemoves).length > 0 ? nextTypedOnRemoves : undefined;
    this.syncTypedOnRemovesToRegistry();
  }

  private ensureOnMouseEnterMapMutable(): TypedOnMouseEnters {
    if (
      this.__typedOnMouseEnters === undefined ||
      this.__typedOnMouseEnters === NO_ON_MOUSE_ENTERS
    ) {
      const existing = typedOnMouseEnterRegistry.get(this.getKey());
      this.__typedOnMouseEnters = existing ?? {};
    }
    return this.__typedOnMouseEnters;
  }

  private syncTypedOnMouseEntersToRegistry(): void {
    if (!this.__typedOnMouseEnters || Object.keys(this.__typedOnMouseEnters).length === 0) {
      typedOnMouseEnterRegistry.delete(this.getKey());
      if (this.__typedOnMouseEnters && Object.keys(this.__typedOnMouseEnters).length === 0) {
        this.__typedOnMouseEnters = undefined;
      }
      return;
    }
    typedOnMouseEnterRegistry.set(this.getKey(), this.__typedOnMouseEnters);
  }

  private setOnMouseEnterFor(type: string, id: string, onMouseEnter: TypedMarkOnMouseEnter): void {
    assertSafeKey(type);
    assertSafeKey(id);

    const callbacks = this.ensureOnMouseEnterMapMutable();
    const typeCallbacks = callbacks[type] ?? (callbacks[type] = {});
    typeCallbacks[id] = onMouseEnter;
    this.syncTypedOnMouseEntersToRegistry();
  }

  private removeOnMouseEnterFor(type: string, id: string): void {
    if (!this.__typedOnMouseEnters) return;
    const typeCallbacks = this.__typedOnMouseEnters[type];
    if (!typeCallbacks) return;

    const updatedTypeCallbacks = omitRecordKey(typeCallbacks, id);
    const hasRemainingCallbacks = Object.keys(updatedTypeCallbacks).length > 0;

    if (hasRemainingCallbacks) {
      this.__typedOnMouseEnters = {
        ...this.__typedOnMouseEnters,
        [type]: updatedTypeCallbacks,
      };
    } else {
      const remainingCallbacks = omitRecordKey(this.__typedOnMouseEnters, type);
      this.__typedOnMouseEnters =
        Object.keys(remainingCallbacks).length > 0 ? remainingCallbacks : undefined;
    }

    this.syncTypedOnMouseEntersToRegistry();
  }

  private pruneTypedOnMouseEnters(): void {
    if (!this.__typedOnMouseEnters || this.__typedOnMouseEnters === NO_ON_MOUSE_ENTERS) {
      this.__typedOnMouseEnters = undefined;
      this.syncTypedOnMouseEntersToRegistry();
      return;
    }

    const nextTypedOnMouseEnters: TypedOnMouseEnters = {};

    for (const [type, callbacks] of Object.entries(this.__typedOnMouseEnters)) {
      const ids = this.__typedIDs[type];
      if (!ids || ids.length === 0) {
        continue;
      }
      const idSet = new Set(ids);
      const filteredCallbacks: { [id: string]: TypedMarkOnMouseEnter } = {};
      for (const [id, callback] of Object.entries(callbacks)) {
        if (idSet.has(id)) {
          filteredCallbacks[id] = callback;
        }
      }
      if (Object.keys(filteredCallbacks).length > 0) {
        nextTypedOnMouseEnters[type] = filteredCallbacks;
      }
    }

    this.__typedOnMouseEnters =
      Object.keys(nextTypedOnMouseEnters).length > 0 ? nextTypedOnMouseEnters : undefined;
    this.syncTypedOnMouseEntersToRegistry();
  }

  private ensureOnMouseLeaveMapMutable(): TypedOnMouseLeaves {
    if (
      this.__typedOnMouseLeaves === undefined ||
      this.__typedOnMouseLeaves === NO_ON_MOUSE_LEAVES
    ) {
      const existing = typedOnMouseLeaveRegistry.get(this.getKey());
      this.__typedOnMouseLeaves = existing ?? {};
    }
    return this.__typedOnMouseLeaves;
  }

  private syncTypedOnMouseLeavesToRegistry(): void {
    if (!this.__typedOnMouseLeaves || Object.keys(this.__typedOnMouseLeaves).length === 0) {
      typedOnMouseLeaveRegistry.delete(this.getKey());
      if (this.__typedOnMouseLeaves && Object.keys(this.__typedOnMouseLeaves).length === 0) {
        this.__typedOnMouseLeaves = undefined;
      }
      return;
    }
    typedOnMouseLeaveRegistry.set(this.getKey(), this.__typedOnMouseLeaves);
  }

  private setOnMouseLeaveFor(type: string, id: string, onMouseLeave: TypedMarkOnMouseLeave): void {
    assertSafeKey(type);
    assertSafeKey(id);

    const callbacks = this.ensureOnMouseLeaveMapMutable();
    const typeCallbacks = callbacks[type] ?? (callbacks[type] = {});
    typeCallbacks[id] = onMouseLeave;
    this.syncTypedOnMouseLeavesToRegistry();
  }

  private removeOnMouseLeaveFor(type: string, id: string): void {
    if (!this.__typedOnMouseLeaves) return;
    const typeCallbacks = this.__typedOnMouseLeaves[type];
    if (!typeCallbacks) return;

    const updatedTypeCallbacks = omitRecordKey(typeCallbacks, id);
    const hasRemainingCallbacks = Object.keys(updatedTypeCallbacks).length > 0;

    if (hasRemainingCallbacks) {
      this.__typedOnMouseLeaves = {
        ...this.__typedOnMouseLeaves,
        [type]: updatedTypeCallbacks,
      };
    } else {
      const remainingCallbacks = omitRecordKey(this.__typedOnMouseLeaves, type);
      this.__typedOnMouseLeaves =
        Object.keys(remainingCallbacks).length > 0 ? remainingCallbacks : undefined;
    }

    this.syncTypedOnMouseLeavesToRegistry();
  }

  private pruneTypedOnMouseLeaves(): void {
    if (!this.__typedOnMouseLeaves || this.__typedOnMouseLeaves === NO_ON_MOUSE_LEAVES) {
      this.__typedOnMouseLeaves = undefined;
      this.syncTypedOnMouseLeavesToRegistry();
      return;
    }

    const nextTypedOnMouseLeaves: TypedOnMouseLeaves = {};

    for (const [type, callbacks] of Object.entries(this.__typedOnMouseLeaves)) {
      const ids = this.__typedIDs[type];
      if (!ids || ids.length === 0) {
        continue;
      }
      const idSet = new Set(ids);
      const filteredCallbacks: { [id: string]: TypedMarkOnMouseLeave } = {};
      for (const [id, callback] of Object.entries(callbacks)) {
        if (idSet.has(id)) {
          filteredCallbacks[id] = callback;
        }
      }
      if (Object.keys(filteredCallbacks).length > 0) {
        nextTypedOnMouseLeaves[type] = filteredCallbacks;
      }
    }

    this.__typedOnMouseLeaves =
      Object.keys(nextTypedOnMouseLeaves).length > 0 ? nextTypedOnMouseLeaves : undefined;
    this.syncTypedOnMouseLeavesToRegistry();
  }

  private invokeOnRemove(type: string, id: string, cause: TypedMarkRemovalCause): void {
    const callbacks = this.getTypedOnRemoves();
    const callback = callbacks[type]?.[id];
    if (!callback) return;

    const editor = $getEditor();
    if (!claimTypedMarkRemovalReport(editor, this.getKey(), type, id)) {
      this.removeOnRemoveFor(type, id);
      return;
    }
    removalReports.get(editor)?.push([type, id]);
    try {
      callback(type, id, cause, this.getTextContent());
    } catch (error) {
      // Thrown here, a host's error would make Lexical discard the whole update — the user's edit
      // with it — and skip this removal's other reports. The editor's error handler gets it once
      // the update is done instead.
      queueMicrotask(() =>
        editor._onError(error instanceof Error ? error : new Error(String(error))),
      );
    }
    this.removeOnRemoveFor(type, id);
  }

  private dispatchRemovedIDs(
    previous: TypedIDs,
    next: TypedIDs,
    cause: TypedMarkRemovalCause,
  ): void {
    const removedPairs = collectRemovedTypeIdPairs(previous, next);
    if (removedPairs.length === 0) return;

    for (const [type, id] of removedPairs) this.invokeOnRemove(type, id, cause);
  }

  private dispatchOnRemoveForTypedIDs(typedIDs: TypedIDs, cause: TypedMarkRemovalCause): void {
    for (const [type, ids] of Object.entries(typedIDs)) {
      if (!ids) continue;

      for (const id of ids) this.invokeOnRemove(type, id, cause);
    }
  }

  private mergeWithAdjacentTypedMarks(): this {
    if (this.hasNoIDsForEveryType()) return this;

    let previousSibling = this.getPreviousSibling();
    while (
      $isTypedMarkNode(previousSibling) &&
      typedIDsAreEqual(previousSibling.getTypedIDs(), this.getTypedIDs())
    ) {
      this.mergeWithPreviousTypedMark(previousSibling);
      previousSibling = this.getPreviousSibling();
    }

    let nextSibling = this.getNextSibling();
    while (
      $isTypedMarkNode(nextSibling) &&
      typedIDsAreEqual(this.getTypedIDs(), nextSibling.getTypedIDs())
    ) {
      this.mergeWithNextTypedMark(nextSibling);
      nextSibling = this.getNextSibling();
    }

    return this;
  }

  private mergeWithPreviousTypedMark(previous: TypedMarkNode): void {
    this.mergeOnClicksFrom(previous.getTypedOnClicks());
    this.mergeOnRemovesFrom(previous.getTypedOnRemoves());
    this.mergeOnMouseEntersFrom(previous.getTypedOnMouseEnters());
    this.mergeOnMouseLeavesFrom(previous.getTypedOnMouseLeaves());

    const previousChildren = previous.getChildren();
    if (previousChildren.length > 0) {
      this.splice(0, 0, previousChildren);
    }

    previous.getWritable().__suppressOnRemoveCallbacks = true;
    previous.remove();
  }

  private mergeWithNextTypedMark(next: TypedMarkNode): void {
    this.mergeOnClicksFrom(next.getTypedOnClicks());
    this.mergeOnRemovesFrom(next.getTypedOnRemoves());
    this.mergeOnMouseEntersFrom(next.getTypedOnMouseEnters());
    this.mergeOnMouseLeavesFrom(next.getTypedOnMouseLeaves());

    const nextChildren = next.getChildren();
    if (nextChildren.length > 0) {
      this.append(...nextChildren);
    }

    next.getWritable().__suppressOnRemoveCallbacks = true;
    next.remove();
  }

  private mergeOnClicksFrom(additional: TypedOnClicks): void {
    if (!additional || Object.keys(additional).length === 0) return;
    const merged = mergeTypedOnClickMaps(this.getTypedOnClicks(), additional);
    if (Object.keys(merged).length === 0) return;

    this.setTypedOnClicks(merged);
  }

  private mergeOnRemovesFrom(additional: TypedOnRemoves): void {
    if (!additional || Object.keys(additional).length === 0) return;
    const merged = mergeTypedOnRemoveMaps(this.getTypedOnRemoves(), additional);
    if (Object.keys(merged).length === 0) return;

    this.setTypedOnRemoves(merged);
  }

  private mergeOnMouseEntersFrom(additional: TypedOnMouseEnters): void {
    if (!additional || Object.keys(additional).length === 0) return;
    const merged = mergeTypedOnMouseEnterMaps(this.getTypedOnMouseEnters(), additional);
    if (Object.keys(merged).length === 0) return;

    this.setTypedOnMouseEnters(merged);
  }

  private mergeOnMouseLeavesFrom(additional: TypedOnMouseLeaves): void {
    if (!additional || Object.keys(additional).length === 0) return;
    const merged = mergeTypedOnMouseLeaveMaps(this.getTypedOnMouseLeaves(), additional);
    if (Object.keys(merged).length === 0) return;

    this.setTypedOnMouseLeaves(merged);
  }
}

function cloneTypedIDs(typedIds: TypedIDs = NO_IDS): TypedIDs {
  const clone: TypedIDs = {};
  for (const [type, ids] of Object.entries(typedIds)) {
    assertSafeKey(type);
    if (!Array.isArray(ids)) {
      clone[type] = [];
      continue;
    }

    const clonedIds: string[] = [];
    for (const id of ids) {
      assertSafeKey(id);
      clonedIds.push(id);
    }

    clone[type] = clonedIds;
  }
  return clone;
}

function cloneTypedOnClicks(typedOnClicks?: TypedOnClicks): TypedOnClicks | undefined {
  if (!typedOnClicks || typedOnClicks === NO_ON_CLICKS) return undefined;

  const clone: TypedOnClicks = {};
  for (const [type, callbacks] of Object.entries(typedOnClicks)) {
    assertSafeKey(type);
    const clonedCallbacks: { [id: string]: TypedMarkOnClick } = {};
    for (const [id, callback] of Object.entries(callbacks)) {
      assertSafeKey(id);
      clonedCallbacks[id] = callback;
    }
    if (Object.keys(clonedCallbacks).length > 0) clone[type] = clonedCallbacks;
  }

  return Object.keys(clone).length > 0 ? clone : undefined;
}

function cloneTypedOnRemoves(typedOnRemoves?: TypedOnRemoves): TypedOnRemoves | undefined {
  if (!typedOnRemoves || typedOnRemoves === NO_ON_REMOVES) return undefined;

  const clone: TypedOnRemoves = {};
  for (const [type, callbacks] of Object.entries(typedOnRemoves)) {
    assertSafeKey(type);
    const clonedCallbacks: { [id: string]: TypedMarkOnRemove } = {};
    for (const [id, callback] of Object.entries(callbacks)) {
      assertSafeKey(id);
      clonedCallbacks[id] = callback;
    }
    if (Object.keys(clonedCallbacks).length > 0) clone[type] = clonedCallbacks;
  }

  return Object.keys(clone).length > 0 ? clone : undefined;
}

function cloneTypedOnMouseEnters(
  typedOnMouseEnters?: TypedOnMouseEnters,
): TypedOnMouseEnters | undefined {
  if (!typedOnMouseEnters || typedOnMouseEnters === NO_ON_MOUSE_ENTERS) return undefined;

  const clone: TypedOnMouseEnters = {};
  for (const [type, callbacks] of Object.entries(typedOnMouseEnters)) {
    assertSafeKey(type);
    const clonedCallbacks: { [id: string]: TypedMarkOnMouseEnter } = {};
    for (const [id, callback] of Object.entries(callbacks)) {
      assertSafeKey(id);
      clonedCallbacks[id] = callback;
    }
    if (Object.keys(clonedCallbacks).length > 0) clone[type] = clonedCallbacks;
  }

  return Object.keys(clone).length > 0 ? clone : undefined;
}

function cloneTypedOnMouseLeaves(
  typedOnMouseLeaves?: TypedOnMouseLeaves,
): TypedOnMouseLeaves | undefined {
  if (!typedOnMouseLeaves || typedOnMouseLeaves === NO_ON_MOUSE_LEAVES) return undefined;

  const clone: TypedOnMouseLeaves = {};
  for (const [type, callbacks] of Object.entries(typedOnMouseLeaves)) {
    assertSafeKey(type);
    const clonedCallbacks: { [id: string]: TypedMarkOnMouseLeave } = {};
    for (const [id, callback] of Object.entries(callbacks)) {
      assertSafeKey(id);
      clonedCallbacks[id] = callback;
    }
    if (Object.keys(clonedCallbacks).length > 0) clone[type] = clonedCallbacks;
  }

  return Object.keys(clone).length > 0 ? clone : undefined;
}

function omitRecordKey<T>(source: { [key: string]: T }, keyToOmit: string): { [key: string]: T } {
  const result: { [key: string]: T } = {};
  for (const [currentKey, value] of Object.entries(source)) {
    if (currentKey !== keyToOmit) {
      result[currentKey] = value;
    }
  }
  return result;
}

function normalizeTypedIDs(source: TypedIDs): { [type: string]: string[] } {
  const normalized: { [type: string]: string[] } = {};
  for (const [type, ids] of Object.entries(source)) {
    if (!ids || ids.length === 0) continue;
    normalized[type] = [...ids].sort();
  }
  return normalized;
}

function collectRemovedTypeIdPairs(previous: TypedIDs, next: TypedIDs): [string, string][] {
  const removed: [string, string][] = [];
  for (const [type, previousIds] of Object.entries(previous)) {
    const nextIds = new Set(next[type] ?? []);
    for (const id of previousIds ?? []) {
      if (!nextIds.has(id)) removed.push([type, id]);
    }
  }
  return removed;
}

function typedIDsAreEqual(a: TypedIDs, b: TypedIDs): boolean {
  const normalizedA = normalizeTypedIDs(a);
  const normalizedB = normalizeTypedIDs(b);

  const typesA = Object.keys(normalizedA).sort();
  const typesB = Object.keys(normalizedB).sort();
  if (typesA.length !== typesB.length) return false;

  for (let i = 0; i < typesA.length; i++) {
    const type = typesA[i];
    if (type !== typesB[i]) return false;

    const idsA = normalizedA[type];
    const idsB = normalizedB[type];
    if (!idsA || !idsB || idsA.length !== idsB.length) return false;
    for (let j = 0; j < idsA.length; j++) {
      if (idsA[j] !== idsB[j]) return false;
    }
  }

  return true;
}

function mergeTypedOnClickMaps(primary: TypedOnClicks, secondary: TypedOnClicks): TypedOnClicks {
  const merged: TypedOnClicks = {};
  const types = new Set([...Object.keys(primary), ...Object.keys(secondary)]);

  for (const type of types) {
    const primaryCallbacks = primary[type] ?? {};
    const secondaryCallbacks = secondary[type] ?? {};
    const ids = new Set([...Object.keys(primaryCallbacks), ...Object.keys(secondaryCallbacks)]);

    const mergedCallbacks: { [id: string]: TypedMarkOnClick } = {};
    for (const id of ids) {
      const callback = primaryCallbacks[id] ?? secondaryCallbacks[id];
      if (callback) mergedCallbacks[id] = callback;
    }

    if (Object.keys(mergedCallbacks).length > 0) merged[type] = mergedCallbacks;
  }

  return merged;
}

function mergeTypedOnRemoveMaps(
  primary: TypedOnRemoves,
  secondary: TypedOnRemoves,
): TypedOnRemoves {
  const merged: TypedOnRemoves = {};
  const types = new Set([...Object.keys(primary), ...Object.keys(secondary)]);

  for (const type of types) {
    const primaryCallbacks = primary[type] ?? {};
    const secondaryCallbacks = secondary[type] ?? {};
    const ids = new Set([...Object.keys(primaryCallbacks), ...Object.keys(secondaryCallbacks)]);

    const mergedCallbacks: { [id: string]: TypedMarkOnRemove } = {};
    for (const id of ids) {
      const callback = primaryCallbacks[id] ?? secondaryCallbacks[id];
      if (callback) mergedCallbacks[id] = callback;
    }

    if (Object.keys(mergedCallbacks).length > 0) merged[type] = mergedCallbacks;
  }

  return merged;
}

function mergeTypedOnMouseEnterMaps(
  primary: TypedOnMouseEnters,
  secondary: TypedOnMouseEnters,
): TypedOnMouseEnters {
  const merged: TypedOnMouseEnters = {};
  const types = new Set([...Object.keys(primary), ...Object.keys(secondary)]);

  for (const type of types) {
    const primaryCallbacks = primary[type] ?? {};
    const secondaryCallbacks = secondary[type] ?? {};
    const ids = new Set([...Object.keys(primaryCallbacks), ...Object.keys(secondaryCallbacks)]);

    const mergedCallbacks: { [id: string]: TypedMarkOnMouseEnter } = {};
    for (const id of ids) {
      const callback = primaryCallbacks[id] ?? secondaryCallbacks[id];
      if (callback) mergedCallbacks[id] = callback;
    }

    if (Object.keys(mergedCallbacks).length > 0) merged[type] = mergedCallbacks;
  }

  return merged;
}

function mergeTypedOnMouseLeaveMaps(
  primary: TypedOnMouseLeaves,
  secondary: TypedOnMouseLeaves,
): TypedOnMouseLeaves {
  const merged: TypedOnMouseLeaves = {};
  const types = new Set([...Object.keys(primary), ...Object.keys(secondary)]);

  for (const type of types) {
    const primaryCallbacks = primary[type] ?? {};
    const secondaryCallbacks = secondary[type] ?? {};
    const ids = new Set([...Object.keys(primaryCallbacks), ...Object.keys(secondaryCallbacks)]);

    const mergedCallbacks: { [id: string]: TypedMarkOnMouseLeave } = {};
    for (const id of ids) {
      const callback = primaryCallbacks[id] ?? secondaryCallbacks[id];
      if (callback) mergedCallbacks[id] = callback;
    }

    if (Object.keys(mergedCallbacks).length > 0) merged[type] = mergedCallbacks;
  }

  return merged;
}

function getTypedClassName(className: string, type: string): string {
  return `${className}-${type}`;
}

/**
 * The CSS class names an annotation carrying `typedIDs` is painted with: per type
 * `<theme.typedMark>-<type>`, `<theme.typedMarkOverlap>-<type>` whenever two ids of the type paint
 * the same text, and `annotationId-<id>` per id. A `<mark>` and the display bytes an annotation is
 * held on are painted with the same names, so one host stylesheet styles both.
 */
export function typedMarkClassNames(theme: EditorThemeClasses, typedIDs: TypedIDs): string[] {
  const names: string[] = [];
  for (const [type, ids] of Object.entries(typedIDs)) {
    names.push(getTypedClassName(theme.typedMark, type));
    if (ids.length > 1) names.push(getTypedClassName(theme.typedMarkOverlap, type));
    for (const id of ids) names.push(getTypedClassName("annotationId", id));
  }
  return names;
}

/**
 * The class name that marks the first (`"start"`) or the last (`"end"`) element an annotation of
 * `type` paints: `<theme.typedMarkStart>-<type>` or `<theme.typedMarkEnd>-<type>`, or `undefined`
 * when the theme names no such prefix. An annotation can paint several elements (a verse number
 * and the text after it, text on both sides of a char span's edge), and a box style on its class
 * repeats on each of them; drawing the block sides on every element and the inline-start or
 * inline-end side only on the element carrying the start or end class draws one box.
 */
export function typedMarkEdgeClassName(
  theme: EditorThemeClasses,
  type: string,
  edge: "start" | "end",
): string | undefined {
  const prefix: unknown = edge === "start" ? theme.typedMarkStart : theme.typedMarkEnd;
  return typeof prefix === "string" ? getTypedClassName(prefix, type) : undefined;
}

/**
 * Gets the external typed mark type.
 *
 * @remarks
 * The prefix is part of the CSS class an annotation's elements carry
 * (`editor-typed-mark-external-<type>`), which hosts style annotations by.
 */
export function externalTypedMarkType(type: string): string {
  return `external-${type}`;
}

export function $createTypedMarkNode(
  typedIds?: TypedIDs,
  typedOnClicks?: TypedOnClicks,
  typedOnRemoves?: TypedOnRemoves,
  typedOnMouseEnters?: TypedOnMouseEnters,
  typedOnMouseLeaves?: TypedOnMouseLeaves,
): TypedMarkNode {
  return $applyNodeReplacement(
    new TypedMarkNode(
      typedIds,
      typedOnClicks,
      typedOnRemoves,
      typedOnMouseEnters,
      typedOnMouseLeaves,
    ),
  );
}

export function $isTypedMarkNode(node: LexicalNode | null | undefined): node is TypedMarkNode {
  return node instanceof TypedMarkNode;
}

export function isSerializedTypedMarkNode(
  node: SerializedLexicalNode | null | undefined,
): node is SerializedTypedMarkNode {
  return node?.type === TypedMarkNode.getType();
}

/**
 * Remove `type`/`id` from every mark in `markKeys` still holding it (`deleteID`), unwrapping any
 * mark `deleteID` leaves holding no id of any type. Returns how many marks held it.
 */
export function $removeTypedMarkId(type: string, id: string, markKeys: Iterable<NodeKey>): number {
  let count = 0;
  for (const key of markKeys) {
    const node = $getNodeByKey(key);
    if (!$isTypedMarkNode(node) || !node.hasID(type, id)) continue;
    count++;
    node.deleteID(type, id);
    if (node.hasNoIDsForEveryType()) $unwrapTypedMarkNode(node);
  }
  return count;
}

// #region adapted from https://github.com/facebook/lexical/blob/92c47217244f9d3c22a59728633fb41a10420724/packages/lexical-mark/src/index.ts

export function $unwrapTypedMarkNode(node: TypedMarkNode): void {
  const children = node.getChildren();
  let target: LexicalNode | null = null;
  for (const child of children) {
    if (target === null) {
      node.insertBefore(child);
    } else {
      target.insertAfter(child);
    }
    target = child;
  }
  node.remove();
}

// #endregion
