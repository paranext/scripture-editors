import { NodeOptions } from "shared";
import { NoteCallerOnClick } from "./ImmutableNoteCallerNode";

/**
 * Configuration options for USJ (Unified Scripture JSON) nodes.
 *
 * @public
 */
export interface UsjNodeOptions extends NodeOptions {
  /** Possible note callers to use when caller is '+'. Defaults to lowercase Latin characters. */
  noteCallers?: string[];
  /** Possible cross-reference callers when caller is '+'. Default ['†']. */
  crossRefCallers?: string[];
  /** Chapter/verse separator for inserted note references (PT9 ChapterVerseSeparator). Default ":". */
  chapterVerseSeparator?: string;
  /** Verse-range separator for inserted note references. Default "-". */
  verseRangeSeparator?: string;
  /** Default caller for inserted footnotes (PT9 DefaultFootnoteCaller). Default "+". */
  defaultFootnoteCaller?: string;
  /** Default caller for inserted cross-references (PT9 DefaultCrossRefCaller). Default "-". */
  defaultCrossRefCaller?: string;
  /** Note caller click handler method. */
  noteCallerOnClick?: NoteCallerOnClick;
  /**
   * Additional marker names to treat as valid, beyond the built-in USFM lists. This prevents
   * "Unexpected <kind> marker" warnings when loading documents that use them. Applied to char,
   * para, note, and milestone markers alike. Markers that are neither built-in, z-prefixed
   * (custom), nor listed here still warn. Additive — never replaces the built-in lists.
   */
  extraValidMarkers?: readonly string[];
}
