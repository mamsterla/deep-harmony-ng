"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { defaultConfig, isConfigured, validateConfig } = require("../src/config");

test("first-run configuration is intentionally incomplete", () => {
    const config = defaultConfig();
    assert.equal(config.bridge.port, 9876);
    assert.equal(isConfigured(config), false);
    assert.doesNotThrow(() => validateConfig(config, { allowIncomplete: true }));
});

test("configured Hub mapping is valid", () => {
    const config = {
        bridge: { host: "0.0.0.0", port: 9876, token: "bridge-secret" },
        hubs: [{
            id: "harmony-ng",
            url: "http://hub.local:8089",
            token: "hub-token-example",
            activities: [{ id: "9", name: "Listen", zone_id: "living-room", roon_zone_id: "zone-1", roon_zone_name: "Living Room" }],
        }],
    };
    assert.equal(isConfigured(config), true);
    assert.equal(validateConfig(config), config);
});
