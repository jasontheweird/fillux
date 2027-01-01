import { test } from "node:test";
import assert from "node:assert/strict";
import { cssToHex, hexToRgb, hsbToRgb, parseHex, rgbToHex, rgbToHsb } from "../editor/color-math";

test("parseHex accepts 6 and 3 digit hex with or without # and gives upper case #RRGGBB", () => {
  assert.equal(parseHex("ff6d00"), "#FF6D00");
  assert.equal(parseHex(" #f60 "), "#FF6600");
  assert.equal(parseHex("#12345"), null);
  assert.equal(parseHex("orange"), null);
});

test("hex and RGB convert both ways", () => {
  assert.deepEqual(hexToRgb("#FF6D00"), { r: 255, g: 109, b: 0 });
  assert.equal(rgbToHex({ r: 255, g: 109, b: 0 }), "#FF6D00");
  assert.equal(rgbToHex({ r: 300, g: -4, b: 12.4 }), "#FF000C");
  assert.equal(hexToRgb("nope"), null);
});

test("HSB of the primaries, black and white match Illustrator's values", () => {
  assert.deepEqual(hsbToRgb({ h: 0, s: 100, b: 100 }), { r: 255, g: 0, b: 0 });
  assert.deepEqual(hsbToRgb({ h: 120, s: 100, b: 100 }), { r: 0, g: 255, b: 0 });
  assert.deepEqual(hsbToRgb({ h: 240, s: 100, b: 50 }), { r: 0, g: 0, b: 128 });
  assert.deepEqual(hsbToRgb({ h: 360, s: 0, b: 100 }), { r: 255, g: 255, b: 255 });
  assert.deepEqual(rgbToHsb({ r: 0, g: 0, b: 0 }), { h: 0, s: 0, b: 0 });
});

test("RGB to HSB and back returns the same colour", () => {
  for (const hex of ["#FF6D00", "#3FA9F5", "#7B61FF", "#18C964", "#8E8E97", "#010203"]) {
    const rgb = hexToRgb(hex)!;
    assert.equal(rgbToHex(hsbToRgb(rgbToHsb(rgb))), hex);
  }
});

test("a grey keeps the hue it is given, so the hue strip does not jump", () => {
  assert.equal(rgbToHsb({ r: 128, g: 128, b: 128 }, 210).h, 210);
});

test("cssToHex reads the colours a browser reports", () => {
  assert.equal(cssToHex("rgb(255, 109, 0)"), "#FF6D00");
  assert.equal(cssToHex("rgba(0, 0, 0, 0.5)"), "#000000");
  assert.equal(cssToHex("#3fa9f5"), "#3FA9F5");
  assert.equal(cssToHex("url(#grad)"), null);
  assert.equal(cssToHex("none"), null);
});
