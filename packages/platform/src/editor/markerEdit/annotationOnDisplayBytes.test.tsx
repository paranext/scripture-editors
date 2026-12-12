/**
 * Annotations over the editor's DISPLAY bytes — an attribute run, a verse number, a milestone's
 * attribute, a note caller, a chapter glyph, a marker glyph — set through `EditorRef.setAnnotation`
 * with settled locations. Display bytes never move into a mark: the node holds the annotation, is
 * painted with the mark's class names, and the document is unchanged.
 *
 * Standard view.
 */
import { TEST_MARK_TYPE } from "../editor-test.utils";
import { mountStandardViewEditor } from "../settledGetUsj.test-helpers";
import {
  $textContaining,
  contentPath,
  propertyPath,
  twoParaUsj,
  typeOver,
} from "../positions/positions.test-helpers";
import {
  $carrierHolding,
  appendToWord,
  displayAnnotated,
  inOneUpdate,
  settleByBlurAndCommit,
} from "./displayAnnotations.test-helpers";
import { MarkerObject, Usj, UsjDocumentLocation } from "@eten-tech-foundation/scripture-utilities";
import { act } from "@testing-library/react";
import {
  $createRangeSelection,
  $getRoot,
  $isElementNode,
  $setSelection,
  LexicalEditor,
  LexicalNode,
  UNDO_COMMAND,
} from "lexical";
import {
  $chapterGlyphTextNode,
  $isChapterNode,
  $isCharNode,
  $isTypedMarkNode,
  $isVerseNode,
  $lastPiece,
  $logicalNextSibling,
  $logicalText,
  $ownerOfRunPiece,
  $pieces,
  $setLogicalText,
  $wrapSelectionInTypedMarkNode,
  NBSP,
  TypedMarkOnRemove,
} from "shared";
import { AnnotationRange, getEditorDelta } from "shared-react";
import { Mock, vi } from "vitest";

type Mounted = Awaited<ReturnType<typeof mountStandardViewEditor>>;

/** A `\w` span as USJ carries it: `lemma` is one of its attributes, which `MarkerObject` leaves
 * untyped. */
type WordChar = MarkerObject & { lemma?: string };

const lemmaWord: WordChar = { type: "char", marker: "w", lemma: "grace", content: ["grace"] };
const lemmaUsj: Usj = twoParaUsj(["In the ", lemmaWord, " of God made"]);
/** `grace`, the `\w` span's `lemma` value. */
const lemmaRange: AnnotationRange = {
  start: { jsonPath: propertyPath([2, 1], "lemma"), propertyOffset: 0 },
  end: { jsonPath: propertyPath([2, 1], "lemma"), propertyOffset: "grace".length },
};

async function annotate(
  mounted: Mounted,
  range: AnnotationRange,
  id = "1",
  onRemove?: TypedMarkOnRemove,
): Promise<void> {
  await act(async () => {
    mounted.ref.current?.setAnnotation(range, "test", id, { onRemove });
    await Promise.resolve();
  });
}

function markCount(lexical: LexicalEditor): number {
  return lexical.getEditorState().read(() => {
    let count = 0;
    const walk = (node: LexicalNode): void => {
      if ($isTypedMarkNode(node)) count++;
      if ($isElementNode(node)) node.getChildren().forEach(walk);
    };
    walk($getRoot());
    return count;
  });
}

function markTexts(lexical: LexicalEditor): string[] {
  return lexical.getEditorState().read(() => {
    const texts: string[] = [];
    const walk = (node: LexicalNode): void => {
      if ($isTypedMarkNode(node)) texts.push(node.getTextContent());
      if ($isElementNode(node)) node.getChildren().forEach(walk);
    };
    walk($getRoot());
    return texts;
  });
}

function paraText(mounted: Mounted): string {
  return mounted.lexical
    .getEditorState()
    .read(() => $getRoot().getChildren()[2]?.getTextContent() ?? "");
}

/** A location at the offset midpoint strictly inside `range`, when its two ends name the same
 * property with at least one byte of room between them (e.g. byte 3 of the run `|grace` is
 * `['lemma'] propertyOffset 2`); `range.end` otherwise, since a single-byte range — every numeric
 * annotation here but `lemma` and `who` — has no interior of its own. */
function interiorLocation(range: AnnotationRange): UsjDocumentLocation {
  const { start, end } = range;
  if (
    "propertyOffset" in start &&
    "propertyOffset" in end &&
    start.jsonPath === end.jsonPath &&
    end.propertyOffset - start.propertyOffset >= 2
  )
    return { ...end, propertyOffset: Math.floor((start.propertyOffset + end.propertyOffset) / 2) };
  return end;
}

describe("an annotation on a char span's attribute value", () => {
  it("is held on the run, painted on exactly its value, and changes neither the display nor getUsj()", async () => {
    const mounted = await mountStandardViewEditor(lemmaUsj);
    const displayBefore = paraText(mounted);
    await annotate(mounted, lemmaRange);

    expect(displayAnnotated(mounted.lexical)).toEqual({ "1": ["grace"] });
    expect(markCount(mounted.lexical)).toBe(0);
    expect(paraText(mounted)).toBe(displayBefore);
    expect(mounted.ref.current?.getUsj()).toEqual(lemmaUsj);
    // The run is `|grace`: its `|` is not held, so it is cut off into its own unpainted piece and
    // only the value's piece is painted, with the class names a mark gets.
    const painted = [
      ...(mounted.lexical.getRootElement()?.querySelectorAll(".annotationId-1") ?? []),
    ].map((element) => ({
      text: element.textContent,
      typed: element.classList.contains(`editor-typed-mark-${TEST_MARK_TYPE}`),
    }));
    expect(painted).toEqual([{ text: "grace", typed: true }]);
    expect(paraText(mounted)).toBe(displayBefore);
  });

  it("reports its removal once, as removed", async () => {
    const onRemove: Mock<TypedMarkOnRemove> = vi.fn();
    const mounted = await mountStandardViewEditor(lemmaUsj);
    await annotate(mounted, lemmaRange, "1", onRemove);
    await act(async () => mounted.ref.current?.removeAnnotation("test", "1"));

    expect(displayAnnotated(mounted.lexical)).toEqual({});
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith(TEST_MARK_TYPE, "1", "removed", "grace");
  });

  it("reports its removal when a mark that once held the same id still holds another", async () => {
    const onRemove: Mock<TypedMarkOnRemove> = vi.fn();
    const mounted = await mountStandardViewEditor(lemmaUsj);
    const sharedContent: AnnotationRange = {
      start: { jsonPath: contentPath([2, 0]), offset: 0 },
      end: { jsonPath: contentPath([2, 0]), offset: "In".length },
    };
    await annotate(mounted, sharedContent, "other");
    await annotate(mounted, sharedContent, "1");
    await act(async () => mounted.ref.current?.removeAnnotation("test", "1"));
    expect(markTexts(mounted.lexical)).toEqual(["In"]);

    await annotate(mounted, lemmaRange, "1", onRemove);
    await act(async () => mounted.ref.current?.removeAnnotation("test", "1"));

    expect(onRemove.mock.calls).toEqual([[TEST_MARK_TYPE, "1", "removed", "grace"]]);
  });

  it("finishes the removal when the host's onRemove throws", async () => {
    const mounted = await mountStandardViewEditor(lemmaUsj);
    const onError = vi.spyOn(mounted.lexical, "_onError").mockImplementation(() => undefined);
    await annotate(mounted, lemmaRange, "1", () => {
      throw new Error("host failure");
    });

    await act(async () => {
      mounted.ref.current?.removeAnnotation("test", "1");
      await Promise.resolve();
    });

    expect(displayAnnotated(mounted.lexical)).toEqual({});
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "host failure" }));
  });

  it("moves to a new range when set again with the same id", async () => {
    const mounted = await mountStandardViewEditor(lemmaUsj);
    await annotate(mounted, lemmaRange);
    await annotate(mounted, {
      start: { jsonPath: propertyPath([2, 1], "lemma"), propertyOffset: 0 },
      end: { jsonPath: propertyPath([2, 1], "lemma"), propertyOffset: 2 },
    });
    expect(displayAnnotated(mounted.lexical)).toEqual({ "1": ["gr"] });
  });
});

describe("an annotation across content and a verse number", () => {
  const verse: MarkerObject = { type: "verse", marker: "v", number: "2" };
  const usj = twoParaUsj(["in the beginning ", verse, "and the earth"]);
  const across: AnnotationRange = {
    start: { jsonPath: contentPath([2, 0]), offset: "in the ".length },
    end: { jsonPath: contentPath([2, 2]), offset: "and".length },
  };
  /** The same content with no display bytes in between: the control for onRemove counts. */
  const contentOnly: AnnotationRange = {
    start: { jsonPath: contentPath([2, 0]), offset: "in the ".length },
    end: { jsonPath: contentPath([2, 0]), offset: "in the beginning".length },
  };

  it("marks none of the text in front of the verse when the range starts at that text's end", async () => {
    const mounted = await mountStandardViewEditor(usj);
    await annotate(mounted, {
      start: { jsonPath: contentPath([2, 0]), offset: "in the beginning ".length },
      end: { jsonPath: contentPath([2, 2]), offset: "and".length },
    });

    expect(markTexts(mounted.lexical)).toEqual(["and"]);
    // The verse's own trailing separator is never held.
    expect(displayAnnotated(mounted.lexical)).toEqual({ "1": ["\\v 2"] });
    expect(mounted.ref.current?.getUsj()).toEqual(usj);
  });

  it("reports its removal no more often than its marks do", async () => {
    const mixed: Mock<TypedMarkOnRemove> = vi.fn();
    const control: Mock<TypedMarkOnRemove> = vi.fn();
    const mounted = await mountStandardViewEditor(usj);
    await annotate(mounted, across, "mixed", mixed);
    const marksBefore = markCount(mounted.lexical);
    const second = await mountStandardViewEditor(usj);
    await annotate(second, contentOnly, "control", control);
    expect(displayAnnotated(mounted.lexical).mixed?.join("")).toContain("2");

    await act(async () => mounted.ref.current?.removeAnnotation("test", "mixed"));
    await act(async () => second.ref.current?.removeAnnotation("test", "control"));

    expect(displayAnnotated(mounted.lexical)).toEqual({});
    expect(mixed.mock.calls.every(([, , cause]) => cause === "removed")).toBe(true);
    // The mixed annotation's marks report it (one call per mark); its verse adds none.
    expect(mixed).toHaveBeenCalledTimes(marksBefore);
    expect(control).toHaveBeenCalledTimes(1);
  });

  /** `and` behind `\v 2`: one mark, and the verse as a carrier. */
  const markAndVerse: AnnotationRange = {
    start: { jsonPath: contentPath([2, 0]), offset: "in the beginning ".length },
    end: { jsonPath: contentPath([2, 2]), offset: "and".length },
  };

  /** Removes every mark in the document the way a deleted node goes: `remove()`. */
  async function removeMarks(mounted: Mounted): Promise<void> {
    await act(async () => {
      mounted.lexical.update(() => {
        const marks: LexicalNode[] = [];
        const walk = (node: LexicalNode): void => {
          if ($isTypedMarkNode(node)) marks.push(node);
          else if ($isElementNode(node)) node.getChildren().forEach(walk);
        };
        walk($getRoot());
        marks.forEach((mark) => mark.remove());
      });
      await Promise.resolve();
    });
  }

  it("reports once when its mark is deleted and the host then removes it from the verse", async () => {
    const onRemove: Mock<TypedMarkOnRemove> = vi.fn();
    const mounted = await mountStandardViewEditor(usj);
    await annotate(mounted, markAndVerse, "1", onRemove);
    await removeMarks(mounted);
    expect(onRemove.mock.calls).toEqual([[TEST_MARK_TYPE, "1", "destroyed", "and"]]);

    await act(async () => mounted.ref.current?.removeAnnotation("test", "1"));

    expect(displayAnnotated(mounted.lexical)).toEqual({});
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  /** Replace the whole of the marked `and` (its own text node) with `x`, as a selection over it
   * and a typed key do. */
  async function typeOverMarkedText(mounted: Mounted): Promise<void> {
    await inOneUpdate(mounted.lexical, () => {
      const and = $textContaining("and");
      const selection = $createRangeSelection();
      selection.anchor.set(and.getKey(), 0, "text");
      selection.focus.set(and.getKey(), and.getTextContentSize(), "text");
      $setSelection(selection);
      selection.insertText("x");
    });
  }

  /** Delete every byte of the verse `\v 2 `, leaving the text on both sides of it. */
  async function deleteVerse(mounted: Mounted): Promise<void> {
    await inOneUpdate(mounted.lexical, () => {
      const before = $textContaining("in the beginning");
      const verse = before.getNextSibling();
      if (!$isVerseNode(verse)) throw new Error("no verse after the text");
      const after = $logicalNextSibling(verse);
      const selection = $createRangeSelection();
      selection.anchor.set(before.getKey(), before.getTextContentSize(), "text");
      if ($isElementNode(after)) selection.focus.set(after.getKey(), 0, "element");
      else if (after) selection.focus.set(after.getKey(), 0, "text");
      $setSelection(selection);
      selection.removeText();
    });
  }

  it("reports once, as destroyed, when an edit takes its mark while the verse still holds it, and nothing when the verse goes later", async () => {
    const onRemove: Mock<TypedMarkOnRemove> = vi.fn();
    const mounted = await mountStandardViewEditor(usj);
    await annotate(mounted, markAndVerse, "1", onRemove);
    expect(markTexts(mounted.lexical)).toEqual(["and"]);

    await typeOverMarkedText(mounted);

    expect(markTexts(mounted.lexical)).toEqual([]);
    expect(displayAnnotated(mounted.lexical)["1"]?.join("")).toContain("2");
    expect(onRemove.mock.calls).toEqual([[TEST_MARK_TYPE, "1", "destroyed", "and"]]);
    // The verse still paints it.
    const painted = mounted.lexical
      .getRootElement()
      ?.getElementsByClassName("annotationId-1").length;
    expect(painted).toBeGreaterThan(0);

    await deleteVerse(mounted);

    expect(displayAnnotated(mounted.lexical)).toEqual({});
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("reports nothing when an edit takes the verse while its mark still holds it, and once when the mark goes later", async () => {
    const onRemove: Mock<TypedMarkOnRemove> = vi.fn();
    const mounted = await mountStandardViewEditor(usj);
    await annotate(mounted, markAndVerse, "1", onRemove);

    await deleteVerse(mounted);

    expect(displayAnnotated(mounted.lexical)).toEqual({});
    expect(markTexts(mounted.lexical)).toEqual(["and"]);
    expect(onRemove).not.toHaveBeenCalled();

    await typeOverMarkedText(mounted);

    expect(markTexts(mounted.lexical)).toEqual([]);
    expect(onRemove.mock.calls).toEqual([[TEST_MARK_TYPE, "1", "destroyed", "and"]]);
  });

  it("reports once when its mark is deleted and the host then sets the same id again", async () => {
    const onRemove: Mock<TypedMarkOnRemove> = vi.fn();
    const mounted = await mountStandardViewEditor(usj);
    await annotate(mounted, markAndVerse, "1", onRemove);
    await removeMarks(mounted);

    await annotate(mounted, contentOnly, "1", onRemove);

    expect(markTexts(mounted.lexical)).toEqual(["beginning"]);
    expect(onRemove.mock.calls).toEqual([[TEST_MARK_TYPE, "1", "destroyed", "and"]]);
  });
});

describe("undoing the deletion of an annotated verse", () => {
  it("reports destroyed once, and the undo brings the annotation back without another report", async () => {
    const onRemove: Mock<TypedMarkOnRemove> = vi.fn();
    const verse: MarkerObject = { type: "verse", marker: "v", number: "2" };
    const mounted = await mountStandardViewEditor(twoParaUsj(["in the beginning ", verse, "and"]));
    await annotate(
      mounted,
      {
        start: { jsonPath: propertyPath([2, 1], "number"), propertyOffset: 0 },
        end: { jsonPath: propertyPath([2, 1], "number"), propertyOffset: 1 },
      },
      "1",
      onRemove,
    );
    expect(displayAnnotated(mounted.lexical)).toEqual({ "1": ["2"] });

    await act(async () => {
      mounted.lexical.update(() => {
        // The whole verse: the hold cuts its glyph into pieces, and deleting a verse removes
        // every one of them.
        const verse = $getRoot()
          .getAllTextNodes()
          .find((node) => $isVerseNode(node));
        if (verse) $pieces(verse).forEach((piece) => piece.remove());
      });
      await Promise.resolve();
    });
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith(TEST_MARK_TYPE, "1", "destroyed", "2");

    await act(async () => mounted.lexical.dispatchCommand(UNDO_COMMAND, undefined));
    expect(displayAnnotated(mounted.lexical)).toEqual({ "1": ["2"] });
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
});

describe("a display-only annotation dropped by a whole-state replacement", () => {
  it("reports nothing when setUsj reloads the document", async () => {
    const onRemove: Mock<TypedMarkOnRemove> = vi.fn();
    const mounted = await mountStandardViewEditor(lemmaUsj);
    await annotate(mounted, lemmaRange, "1", onRemove);
    await act(async () => {
      mounted.ref.current?.setUsj(twoParaUsj(["In the beginning"]));
      // LoadStatePlugin applies the load in a microtask.
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(displayAnnotated(mounted.lexical)).toEqual({});
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("reports nothing when the commit that set it is undone", async () => {
    const onRemove: Mock<TypedMarkOnRemove> = vi.fn();
    const mounted = await mountStandardViewEditor(lemmaUsj);
    await annotate(mounted, lemmaRange, "1", onRemove);
    await act(async () => mounted.lexical.dispatchCommand(UNDO_COMMAND, undefined));
    expect(onRemove).not.toHaveBeenCalled();
  });
});

/** One display-byte kind: the document, the settled range naming its bytes, what the carrier
 * then holds, and the paragraph an unrelated literal is typed into to force a settle. */
interface Kind {
  name: string;
  usj: Usj;
  range: AnnotationRange;
  held: string[];
  /** Text in the first paragraph to type a literal after. */
  literalHost: string;
}

/** A `qt-s` milestone as USJ carries it: `who` is one of its attributes, which `MarkerObject`
 * leaves untyped. */
type QuoteMilestone = MarkerObject & { who?: string };

const verse2: MarkerObject = { type: "verse", marker: "v", number: "2", altnumber: "3" };
const quote: QuoteMilestone = { type: "ms", marker: "qt-s", who: "Pilate" };
const nd: MarkerObject = { type: "char", marker: "nd", content: ["LORD"] };
const verseUsj = twoParaUsj(["in the beginning ", verse2, "and the earth"]);
/** `2`, the verse's number. */
const verseNumberRange: AnnotationRange = {
  start: { jsonPath: propertyPath([2, 1], "number"), propertyOffset: 0 },
  end: { jsonPath: propertyPath([2, 1], "number"), propertyOffset: 1 },
};
/** `3`, the verse's alternate number. */
const altnumberRange: AnnotationRange = {
  start: { jsonPath: propertyPath([2, 1], "altnumber"), propertyOffset: 0 },
  end: { jsonPath: propertyPath([2, 1], "altnumber"), propertyOffset: 1 },
};
/** `1`, the chapter's number. */
const chapterNumberRange: AnnotationRange = {
  start: { jsonPath: propertyPath([1], "number"), propertyOffset: 0 },
  end: { jsonPath: propertyPath([1], "number"), propertyOffset: 1 },
};

const KINDS: Kind[] = [
  {
    name: "a char span's attribute value",
    usj: lemmaUsj,
    range: lemmaRange,
    held: ["grace"],
    literalHost: " of God made",
  },
  {
    name: "a verse number",
    usj: verseUsj,
    range: verseNumberRange,
    held: ["2"],
    literalHost: "and the earth",
  },
  {
    name: "a verse's alternate number",
    usj: verseUsj,
    range: altnumberRange,
    held: ["3"],
    literalHost: "and the earth",
  },
  {
    name: "a milestone's attribute",
    usj: twoParaUsj(["said to him ", quote, " What is truth?"]),
    range: {
      start: { jsonPath: propertyPath([2, 1], "who"), propertyOffset: 0 },
      end: { jsonPath: propertyPath([2, 1], "who"), propertyOffset: "Pilate".length },
    },
    held: ["Pilate"],
    literalHost: " What is truth?",
  },
  {
    name: "a chapter number",
    usj: twoParaUsj(["In the beginning"]),
    range: chapterNumberRange,
    held: ["1"],
    literalHost: "In the beginning",
  },
  {
    name: "a char span's opening marker",
    usj: twoParaUsj(["the ", nd, " made"]),
    range: {
      start: { jsonPath: contentPath([2, 1]) },
      end: { jsonPath: propertyPath([2, 1], "marker"), propertyOffset: "nd".length },
    },
    held: ["\\nd"],
    literalHost: " made",
  },
];

describe.each(KINDS)("an annotation on $name", ({ usj, range, held, literalHost }) => {
  it("is held on the display bytes and leaves the document and every mark alone", async () => {
    const mounted = await mountStandardViewEditor(usj);
    const displayBefore = paraText(mounted);
    await annotate(mounted, range);

    expect(displayAnnotated(mounted.lexical)).toEqual({ "1": held });
    expect(markCount(mounted.lexical)).toBe(0);
    expect(paraText(mounted)).toBe(displayBefore);
    expect(mounted.ref.current?.getUsj()).toEqual(usj);
  });

  it("reports a selection inside it exactly as it does without the annotation", async () => {
    const plain = await mountStandardViewEditor(usj);
    const annotated = await mountStandardViewEditor(usj);
    await annotate(annotated, range);
    const point = interiorLocation(range);
    for (const mounted of [plain, annotated])
      await act(async () => {
        mounted.ref.current?.setSelection({ start: point });
        await Promise.resolve();
      });
    expect(plain.ref.current?.getSelection()).toEqual({ start: point });
    expect(annotated.ref.current?.getSelection()).toEqual(plain.ref.current?.getSelection());
  });

  it("survives the display-run sync re-running on its owner", async () => {
    const mounted = await mountStandardViewEditor(usj);
    await annotate(mounted, range);
    await act(async () => {
      mounted.lexical.update(() => {
        const carrier = $carrierHolding("1");
        // A run's owner is found through the registry's owner walk (a value inside an
        // `AttributeRunNode` sits two levels below it); a glyph, verse or chapter text is owned by
        // itself or its parent.
        const owner = $ownerOfRunPiece(carrier)?.owner ?? carrier.getParent() ?? carrier;
        owner.markDirty();
        carrier.markDirty();
      });
      await Promise.resolve();
    });
    expect(displayAnnotated(mounted.lexical)).toEqual({ "1": held });
    expect(mounted.ref.current?.getUsj()).toEqual(usj);
  });

  it("is carried through a settle of its paragraph", async () => {
    const mounted = await mountStandardViewEditor(usj);
    await annotate(mounted, range);
    await typeOver(mounted.lexical, literalHost, `${literalHost} \\wj x\\wj*`);
    settleByBlurAndCommit(mounted);

    expect(JSON.stringify(mounted.ref.current?.getUsj())).toContain('"marker":"wj"');
    expect(displayAnnotated(mounted.lexical)).toEqual({ "1": held });
  });
});

describe("a collapsed note's caller", () => {
  it("holds the annotation on its caller decorator", async () => {
    const note: MarkerObject = {
      type: "note",
      marker: "f",
      caller: "+",
      content: [{ type: "char", marker: "ft", content: ["note body"] }],
    };
    const usj = twoParaUsj(["before ", note, " after"]);
    const mounted = await mountStandardViewEditor(usj);
    await annotate(mounted, {
      start: { jsonPath: propertyPath([2, 1], "caller"), propertyOffset: 0 },
      end: { jsonPath: propertyPath([2, 1], "caller"), propertyOffset: 1 },
    });
    expect(displayAnnotated(mounted.lexical)).toEqual({ "1": ["+"] });
    expect(mounted.ref.current?.getUsj()).toEqual(usj);
  });

  it("reports the caller it displays when the annotation is removed", async () => {
    const onRemove: Mock<TypedMarkOnRemove> = vi.fn();
    const note: MarkerObject = {
      type: "note",
      marker: "f",
      caller: "+",
      content: [{ type: "char", marker: "ft", content: ["note body"] }],
    };
    const mounted = await mountStandardViewEditor(twoParaUsj(["before ", note, " after"]));
    await annotate(
      mounted,
      {
        start: { jsonPath: propertyPath([2, 1], "caller"), propertyOffset: 0 },
        end: { jsonPath: propertyPath([2, 1], "caller"), propertyOffset: 1 },
      },
      "1",
      onRemove,
    );

    await act(async () => mounted.ref.current?.removeAnnotation("test", "1"));

    expect(onRemove.mock.calls).toEqual([[TEST_MARK_TYPE, "1", "removed", "+"]]);
  });
});

describe("an annotated chapter number", () => {
  it("is carried through a settle of the chapter's alternate-number attribute", async () => {
    const mounted = await mountStandardViewEditor(twoParaUsj(["In the beginning"]));
    await annotate(mounted, chapterNumberRange);
    await act(async () => {
      mounted.lexical.update(() => {
        const chapter = $getRoot().getChildren().find($isChapterNode);
        const head = chapter && $chapterGlyphTextNode(chapter);
        if (!head) throw new Error("no chapter glyph");
        // Typed at the glyph's end: the annotation cuts the glyph, so its end is its last piece.
        const glyph = $lastPiece(head);
        glyph.setTextContent(`${glyph.getTextContent()}\\ca 5\\ca*`);
        glyph.select(glyph.getTextContentSize(), glyph.getTextContentSize());
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      mounted.lexical.update(() => $textContaining("depart here").select(1, 1));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mounted.ref.current?.getUsj()?.content[1]).toEqual({
      type: "chapter",
      marker: "c",
      number: "1",
      altnumber: "5",
    });
    expect(displayAnnotated(mounted.lexical)).toEqual({ "1": ["1"] });
  });
});

describe("typing inside an annotated alternate number", () => {
  it("sends the same ops as it would without the annotation", async () => {
    const plainChange = vi.fn();
    const annotatedChange = vi.fn();
    const plain = await mountStandardViewEditor(verseUsj, { onUsjChange: plainChange });
    const annotated = await mountStandardViewEditor(verseUsj, { onUsjChange: annotatedChange });
    await annotate(annotated, altnumberRange);
    for (const mounted of [plain, annotated])
      await act(async () => {
        mounted.lexical.update(() => {
          // The annotated value is cut into pieces at the hold: edited as one carrier.
          const value = $getRoot()
            .getAllTextNodes()
            .find((node) => $logicalText(node) === `${NBSP}3`);
          if (!value) throw new Error("no \\va value");
          $setLogicalText(value, `${NBSP}34`).select(3, 3);
        });
        await Promise.resolve();
      });
    // An alternate number's bytes are display bytes, which the delta excludes, so the edit is
    // announced with no ops; the annotation must not add any.
    expect(plainChange).toHaveBeenCalledTimes(1);
    expect(annotatedChange).toHaveBeenCalledTimes(1);
    expect(annotatedChange.mock.calls.at(-1)?.[0]).toEqual(plainChange.mock.calls.at(-1)?.[0]);
    expect(annotatedChange.mock.calls.at(-1)?.[1]).toEqual(plainChange.mock.calls.at(-1)?.[1]);
    // A full-document delta walks every node, including the annotated verse's own embed, not just
    // the ops the edit itself announced.
    expect(getEditorDelta(annotated.lexical.getEditorState())).toEqual(
      getEditorDelta(plain.lexical.getEditorState()),
    );
    expect(displayAnnotated(annotated.lexical)).toEqual({ "1": ["3"] });
  });
});

describe("the display-run sync rewriting an annotated run to a new owner value", () => {
  /** Set the `\w` span's `lemma`, which the display-run sync writes into its run. */
  async function setLemma(mounted: Mounted, lemma: string): Promise<void> {
    await act(async () => {
      mounted.lexical.update(() => {
        const word = $carrierHolding("1").getParent();
        if (!$isCharNode(word)) throw new Error("no \\w span");
        word.setUnknownAttributes({ ...word.getUnknownAttributes(), lemma });
      });
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  /** Set the verse's alternate number, which the display-run sync writes into its `\va` run. */
  async function setAltnumber(mounted: Mounted, altnumber: string): Promise<void> {
    await act(async () => {
      mounted.lexical.update(() => {
        const verse = $getRoot().getAllTextNodes().find($isVerseNode);
        if (!verse) throw new Error("no verse");
        verse.setAltnumber(altnumber);
      });
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  /** The whole run holding the annotation, however the annotation cuts it into pieces. */
  function $annotatedRunText(mounted: Mounted): string {
    return mounted.lexical.getEditorState().read(() => $logicalText($carrierHolding("1")));
  }

  it("keeps the annotation on the value's surviving bytes, change after change", async () => {
    const onRemove: Mock<TypedMarkOnRemove> = vi.fn();
    const mounted = await mountStandardViewEditor(lemmaUsj);
    await annotate(mounted, lemmaRange, "1", onRemove);

    await setLemma(mounted, "gracious");
    expect($annotatedRunText(mounted)).toBe("|gracious");
    // `gracious` keeps `grac` of `grace`; its new bytes stay outside the range.
    expect(displayAnnotated(mounted.lexical)).toEqual({ "1": ["grac"] });

    // The range is measured against `|gracious` after the first change, so the `e` written back is
    // a new byte at its edge, outside it, as text typed beside a mark is.
    await setLemma(mounted, "grace");
    expect($annotatedRunText(mounted)).toBe("|grace");
    expect(displayAnnotated(mounted.lexical)).toEqual({ "1": ["grac"] });
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("keeps the annotation on the surviving digit when a verse's alternate number changes", async () => {
    const onRemove: Mock<TypedMarkOnRemove> = vi.fn();
    const mounted = await mountStandardViewEditor(verseUsj);
    await annotate(mounted, altnumberRange, "1", onRemove);

    await setAltnumber(mounted, "34");
    expect($annotatedRunText(mounted)).toBe(`${NBSP}34`);
    expect(displayAnnotated(mounted.lexical)).toEqual({ "1": ["3"] });
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("does not bring back an annotation whose bytes a rewrite dropped", async () => {
    const onRemove: Mock<TypedMarkOnRemove> = vi.fn();
    const mounted = await mountStandardViewEditor(verseUsj);
    await annotate(mounted, altnumberRange, "1", onRemove);

    await setAltnumber(mounted, "4");
    expect(displayAnnotated(mounted.lexical)).toEqual({});
    await setAltnumber(mounted, "3");
    expect(displayAnnotated(mounted.lexical)).toEqual({});
    expect(onRemove.mock.calls).toEqual([[TEST_MARK_TYPE, "1", "destroyed", "3"]]);
  });
});

describe("typing content after an annotated verse", () => {
  it("sends the same ops as it would without the annotation", async () => {
    const plainChange = vi.fn();
    const annotatedChange = vi.fn();
    const plain = await mountStandardViewEditor(verseUsj, { onUsjChange: plainChange });
    const annotated = await mountStandardViewEditor(verseUsj, { onUsjChange: annotatedChange });
    await annotate(annotated, verseNumberRange);
    await annotate(annotated, altnumberRange, "2");
    for (const mounted of [plain, annotated])
      await typeOver(mounted.lexical, "and the earth", "and all the earth", "and all".length);

    const ops = plainChange.mock.calls.at(-1)?.[1];
    expect(ops?.length).toBeGreaterThan(0);
    expect(annotatedChange.mock.calls.at(-1)?.[1]).toEqual(ops);
    expect(displayAnnotated(annotated.lexical)).toEqual({ "1": ["2"], "2": ["3"] });
  });
});

describe("an annotation mark that the settle leaves on display bytes alone", () => {
  it("reports its removal once from the carrier once no mark holds it", async () => {
    const onRemove: Mock<TypedMarkOnRemove> = vi.fn();
    const bareWord: MarkerObject = { type: "char", marker: "w", content: ["grace"] };
    const mounted = await mountStandardViewEditor(twoParaUsj(["In the ", bareWord, " of God"]));
    const typed = '|lemma="grace"';
    await appendToWord(mounted.lexical, typed);
    await act(async () => {
      mounted.lexical.update(() => {
        const text = $textContaining(typed);
        const start = text.getTextContent().indexOf('|lemma="');
        const selection = $createRangeSelection();
        selection.anchor.set(text.getKey(), start, "text");
        selection.focus.set(text.getKey(), start + '|lemma="'.length, "text");
        $wrapSelectionInTypedMarkNode(selection, TEST_MARK_TYPE, "c1", undefined, onRemove);
        $textContaining("depart here").select(1, 1);
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    // The settle re-spells `|lemma="grace"` as `|grace`: of the marked bytes only the `|` is kept,
    // so the annotation is left on the run's `|` with no mark.
    settleByBlurAndCommit(mounted);
    expect(markCount(mounted.lexical)).toBe(0);
    expect(displayAnnotated(mounted.lexical)).toEqual({ c1: ["|"] });
    // The mark becoming a display-only carrier is not a loss: the annotation is still held, so the
    // settle itself reports nothing.
    expect(onRemove).not.toHaveBeenCalled();
    const callsBefore = onRemove.mock.calls.length;

    await act(async () => {
      mounted.lexical.update(() => {
        const word = $carrierHolding("c1").getParent();
        if (!$isCharNode(word)) throw new Error("no \\w span");
        word.remove();
      });
      await Promise.resolve();
    });

    expect(displayAnnotated(mounted.lexical)).toEqual({});
    expect(onRemove.mock.calls.slice(callsBefore)).toEqual([
      [TEST_MARK_TYPE, "c1", "destroyed", "|"],
    ]);
  });
});
