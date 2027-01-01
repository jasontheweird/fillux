import { test } from "node:test";
import assert from "node:assert/strict";
import { CHUNK_CHARS, docFromExport, readDoc, splitText, withoutMetadata, writeDoc, type PluginDataHolder } from "../plugin/doc-store";

const fakeNode = (): PluginDataHolder & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getPluginData: (k) => data.get(k) ?? "",
    setPluginData: (k, v) => { if (v === "") data.delete(k); else data.set(k, v); },
  };
};

test("splitText cuts text into pieces of at most the chunk size and joins back to the same text", () => {
  const text = "x".repeat(CHUNK_CHARS * 2 + 5);
  const parts = splitText(text);
  assert.equal(parts.length, 3);
  assert.ok(parts.every((p) => p.length <= CHUNK_CHARS));
  assert.equal(parts.join(""), text);
});

test("each stored chunk stays under Figma's 100 kB pluginData entry limit, even in 3-byte characters", () => {
  const parts = splitText("ệ".repeat(CHUNK_CHARS * 3));
  assert.ok(parts.every((p) => new TextEncoder().encode(p).length < 100_000));
});

test("writeDoc then readDoc returns the same document", () => {
  const node = fakeNode(), doc = JSON.stringify({ shapes: [{ id: 1, name: "Hộp" }], nextId: 2, pad: "y".repeat(70_000) });
  writeDoc(node, doc);
  assert.equal(readDoc(node), doc);
  assert.equal(node.getPluginData("doc.n"), "3");
});

test("a shorter document removes the chunks a longer one left behind", () => {
  const node = fakeNode();
  writeDoc(node, "a".repeat(CHUNK_CHARS * 3));
  writeDoc(node, "short");
  assert.equal(readDoc(node), "short");
  assert.equal(node.data.has("doc.1"), false);
  assert.equal(node.data.has("doc.2"), false);
});

test("readDoc returns null for a node without a document", () => {
  assert.equal(readDoc(fakeNode()), null);
});

test("docFromExport reads the escaped document out of an export, and withoutMetadata drops it", () => {
  const doc = { shapes: [{ id: 1, name: "a<b & \"c\"" }], nextId: 2 };
  const esc = JSON.stringify(doc).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg">\n<metadata id="fillux-doc">${esc}</metadata>\n<g id="Box"><path d="M0 0L1 1Z"/></g></svg>`;
  assert.deepEqual(JSON.parse(docFromExport(svg)!), doc);
  assert.ok(!withoutMetadata(svg).includes("metadata"));
  assert.ok(withoutMetadata(svg).includes('<g id="Box">'));
  assert.equal(docFromExport("<svg></svg>"), null);
});
