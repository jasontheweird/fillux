import { test } from "node:test";
import assert from "node:assert/strict";
import { byWeight, familiesOf, sameStyle } from "../editor/font-faces";
import { matching } from "../editor/font-picker";

test("the font list: everything until something is typed, then the names holding every word, best start first", () => {
  const all = ["Arial Bold", "Be Vietnam Pro Bold", "Futura Bold", "Inter Bold", "Inter Regular", "Noto Sans Inter"];
  assert.deepEqual(matching(all, ""), all);
  assert.deepEqual(matching(all, "inter"), ["Inter Bold", "Inter Regular", "Noto Sans Inter"]);
  assert.deepEqual(matching(all, "bold viet"), ["Be Vietnam Pro Bold"]);
  assert.deepEqual(matching(all, "zzz"), []);
});

test("typeface and weight: each typeface once, its styles light to heavy, and the weight kept when the typeface changes", () => {
  assert.deepEqual(familiesOf([{ family: "Inter", style: "Regular" }, { family: "Inter", style: "Bold" }, { family: "Futura", style: "Medium" }]), ["Inter", "Futura"]);
  assert.deepEqual(byWeight(["Bold Italic", "Black", "Regular", "Semi Bold", "ExtraLight", "Italic", "Extra Bold", "Thin", "Bold", "Medium", "Light"]),
    ["Thin", "ExtraLight", "Light", "Regular", "Medium", "Semi Bold", "Bold", "Extra Bold", "Black", "Italic", "Bold Italic"]);
  assert.equal(sameStyle(["Regular", "Bold"], "Bold"), "Bold");
  assert.equal(sameStyle(["Medium", "Bold", "Medium Italic"], "Regular"), "Medium");
  assert.equal(sameStyle(["Regular", "SemiBold"], "Semi Bold"), "SemiBold");
  assert.equal(sameStyle([], "Regular"), undefined);
});
