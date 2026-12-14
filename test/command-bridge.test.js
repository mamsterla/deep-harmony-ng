"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { CommandBridge } = require("../src/command-bridge");

function subject() {
    const calls = [];
    const transport = new Proxy({}, { get: (_target, name) => (...args) => calls.push([name, ...args]) });
    const zone = { zone_id: "zone-1", outputs: [{ output_id: "output-1" }], settings: { loop: "disabled", shuffle: false, auto_radio: false } };
    return { calls, bridge: new CommandBridge({ token: "secret", resolveZone: id => id === "zone-1" ? zone : undefined, transport }) };
}

test("routes Harmony remote commands to Roon transport", async () => {
    const { bridge, calls } = subject();
    await bridge.dispatch({ zone_id: "zone-1", command: "Next" });
    await bridge.dispatch({ zone_id: "zone-1", command: "SkipBack" });
    await bridge.dispatch({ zone_id: "zone-1", command: "Shuffle" });
    assert.deepEqual(calls.map(call => call[0]), ["control", "seek", "change_settings"]);
    assert.equal(calls[1][3], -30);
    assert.deepEqual(calls[2][2], { shuffle: true });
});

test("uses the zone output for volume and mute", async () => {
    const { bridge, calls } = subject();
    await bridge.dispatch({ zone_id: "zone-1", command: "VolumeUp" });
    await bridge.dispatch({ zone_id: "zone-1", command: "Mute" });
    assert.deepEqual(calls[0], ["change_volume", { output_id: "output-1" }, "relative_step", 1]);
    assert.deepEqual(calls[1], ["mute", { output_id: "output-1" }, "toggle"]);
});

test("rejects unknown zones and commands", async () => {
    const { bridge } = subject();
    await assert.rejects(bridge.dispatch({ zone_id: "missing", command: "Next" }), /Unknown zone_id/);
    await assert.rejects(bridge.dispatch({ zone_id: "zone-1", command: "Bogus" }), /Unsupported command/);
});
