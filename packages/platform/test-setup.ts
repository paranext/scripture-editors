import { beforeAll, beforeEach } from "vitest";

// Polyfill browser globals missing from jsdom that @lexical/rich-text references at runtime.
// objectKlassEquals(event, DragEvent) and objectKlassEquals(event, ClipboardEvent) check
// objectClass.name, so these constructors must exist as named classes. Mirrors
// libs/shared-react/test-setup.ts.

if (typeof globalThis.DragEvent === "undefined") {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (globalThis as any).DragEvent = class DragEvent extends Event {};
}

if (typeof globalThis.ClipboardEvent === "undefined") {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (globalThis as any).ClipboardEvent = class ClipboardEvent extends Event {};
}

// The adaptor logs each marker problem once for as long as its module is loaded, so without a reset
// a problem one test logged would be missing from the next test's log, and a test asserting that a
// problem is NOT logged could pass only because an earlier test had used the message up.
//
// Imported here rather than at the top of this file: a module a setup file imports is already cached
// when the test file runs, which would disable that file's `vi.mock` of anything the adaptor loads.
// Imported once rather than before each test: after a test calls `vi.resetModules()`, a new import
// would reset a fresh copy of the module instead of the one the test file holds.
let resetReportedProblems: () => void;

// In a test file that does not load the adaptor itself, this import loads the whole editor, which can
// take longer than the default hook timeout on a busy machine.
const ADAPTOR_IMPORT_TIMEOUT_MS = 60_000;

beforeAll(async () => {
  ({ resetReportedProblems } = await import("./src/editor/adaptors/usj-editor.adaptor"));
}, ADAPTOR_IMPORT_TIMEOUT_MS);

beforeEach(() => {
  resetReportedProblems();
});
