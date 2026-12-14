"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { SettingsUi } = require("../src/settings-ui");

function makeUi() {
    const extension = {
        config: { bridge: { host: "0.0.0.0", port: 9876, token: "old-secret" }, hubs: [] },
        roon: { register_service: () => ({ send_continue_all() {} }) },
        record() {},
    };
    const ui = new SettingsUi(extension);
    ui.activities = [{ id: "9", name: "Listen to Roon" }];
    return ui;
}

test("settings values create a Hub activity mapping without exposing old secrets", () => {
    const ui = makeUi();
    const config = ui.configFromValues({
        hub_url: "http://hub.local:8089",
        hub_pat: "hub-token-new",
        bridge_token: "bridge-new",
        bridge_port: 9876,
        mapping_1_activity: "9",
        mapping_1_zone_id: "living-room",
        mapping_1_zone: { zone_id: "zone-1", display_name: "Living Room" },
    });
    assert.equal(config.hubs[0].activities[0].name, "Listen to Roon");
    assert.equal(config.hubs[0].activities[0].roon_zone_id, "zone-1");
    assert.equal(config.bridge.token, "bridge-new");
});

test("blank credential fields retain saved secrets", () => {
    const ui = makeUi();
    ui.extension.config.hubs = [{ id: "hub", url: "http://hub.local:8089", token: "hub-token-old", activities: [] }];
    const config = ui.configFromValues({
        hub_url: "http://hub.local:8089",
        hub_pat: "",
        bridge_token: "",
        bridge_port: 9876,
    });
    assert.equal(config.hubs[0].token, "hub-token-old");
    assert.equal(config.bridge.token, "old-secret");
});
