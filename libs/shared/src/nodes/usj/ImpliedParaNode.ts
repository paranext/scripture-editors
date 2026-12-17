/** Conforms with USJ v3.1 and adapted from @see https://docs.usfm.bible/usfm/3.1/para/index.html */

import {
  $applyNodeReplacement,
  createState,
  LexicalNode,
  ParagraphNode,
  RangeSelection,
  SerializedLexicalNode,
  SerializedParagraphNode,
} from "lexical";
import { PARA_MARKER_DEFAULT } from "./node-constants.js";
import { $createParaNode, ParaNode } from "./ParaNode.js";

export const IMPLIED_PARA_VERSION = 1;

/**
 * Set on an implied paragraph that loading made around a run of inline items at the root that holds
 * no text and no verse. Lexical requires that paragraph, but the collab ops leave it out: the run
 * stays on the line of the paragraph before it, as it did before Lexical required one. Another
 * product reads and writes those ops, so their shape must not change.
 */
export const noOpsLineState = createState("noOpsLine", {
  parse: (value) => value === true,
});

export type SerializedImpliedParaNode = SerializedParagraphNode;

export class ImpliedParaNode extends ParagraphNode {
  static override getType(): string {
    return "implied-para";
  }

  static override clone(node: ImpliedParaNode): ImpliedParaNode {
    return new ImpliedParaNode(node.__key);
  }

  static override importJSON(serializedNode: SerializedImpliedParaNode): ImpliedParaNode {
    return $createImpliedParaNode().updateFromJSON(serializedNode);
  }

  getMarker(): string {
    return PARA_MARKER_DEFAULT;
  }

  override exportJSON(): SerializedImpliedParaNode {
    return {
      ...super.exportJSON(),
      type: this.getType(),
      version: IMPLIED_PARA_VERSION,
    };
  }

  // Mutation

  /**
   * The line a split of this one (Enter, a pasted line break) puts after it: a `\p` paragraph
   * (the marker this line reports), not another line with no marker. Adjacent lines with no marker
   * are saved as one run of text, so a second one would lose the break.
   */
  override insertNewAfter(rangeSelection: RangeSelection, restoreSelection: boolean): ParaNode {
    const newElement = $createParaNode(this.getMarker());
    newElement.setTextFormat(rangeSelection.format);
    newElement.setTextStyle(rangeSelection.style);
    newElement.setDirection(this.getDirection());
    newElement.setFormat(this.getFormatType());
    newElement.setStyle(this.getTextStyle());
    this.insertAfter(newElement, restoreSelection);
    return newElement;
  }
}

export function $createImpliedParaNode(): ImpliedParaNode {
  return $applyNodeReplacement(new ImpliedParaNode());
}

export function $isImpliedParaNode(node: LexicalNode | null | undefined): node is ImpliedParaNode {
  return node instanceof ImpliedParaNode;
}

export function isSerializedImpliedParaNode(
  node: SerializedLexicalNode | null | undefined,
): node is SerializedImpliedParaNode {
  return node?.type === ImpliedParaNode.getType();
}
