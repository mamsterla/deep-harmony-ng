"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { DeepHarmonyNg } = require("../src/roon-extension");

test("captures zone lists from both transport response shapes", () => {
    const extension = Object.create(DeepHarmonyNg.prototype);
    extension.zones = new Map();
    extension.captureZones({ zones: [{ zone_id: "a", display_name: "A" }] });
    extension.captureZones({ zones_changed: [{ zone_id: "b", display_name: "B" }] });
    extension.captureZones({ zones: {} });
    assert.equal(extension.zones.get("a").display_name, "A");
    assert.equal(extension.zones.get("b").display_name, "B");
});
