"use strict";

const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_PATH = process.env.DEEP_HARMONY_NG_CONFIG ||
    path.resolve(process.cwd(), "config.json");

function required(value, name) {
    if (typeof value !== "string" || value.trim() === "") {
        throw new Error(`${name} must be a non-empty string`);
    }
    return value;
}

function loadConfig(file = DEFAULT_PATH) {
    let config;
    try {
        config = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
        throw new Error(`Cannot load ${file}: ${error.message}`);
    }

    required(config.bridge?.token, "bridge.token");
    if (!Number.isInteger(config.bridge?.port) || config.bridge.port < 1 || config.bridge.port > 65535) {
        throw new Error("bridge.port must be an integer from 1 to 65535");
    }
    if (!Array.isArray(config.hubs) || config.hubs.length === 0) {
        throw new Error("hubs must contain at least one Hub");
    }

    const zones = new Set();
    for (const hub of config.hubs) {
        required(hub.id, "hub.id");
        required(hub.url, `hub ${hub.id}.url`);
        if (!Array.isArray(hub.activities)) throw new Error(`hub ${hub.id}.activities must be an array`);
        for (const activity of hub.activities) {
            required(activity.id, `hub ${hub.id} activity.id`);
            required(activity.name, `hub ${hub.id} activity.name`);
            required(activity.zone_id, `hub ${hub.id} activity.zone_id`);
            if (!activity.roon_zone_id) required(activity.roon_zone_name, `hub ${hub.id} activity.roon_zone_name`);
            if (zones.has(activity.zone_id)) throw new Error(`zone_id ${activity.zone_id} is mapped more than once`);
            zones.add(activity.zone_id);
        }
    }
    return config;
}

module.exports = { DEFAULT_PATH, loadConfig };
