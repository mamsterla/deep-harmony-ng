"use strict";

const RoonApiSettings = require("node-roon-api-settings");
const { HarmonyClient } = require("./harmony-client");
const { validateConfig } = require("./config");

const MAX_MAPPINGS = 4;

class SettingsUi {
    constructor(extension) {
        this.extension = extension;
        this.activities = [];
        this.discoveryError = "";
        this.service = new RoonApiSettings(extension.roon, {
            get_settings: callback => this.getSettings(callback),
            save_settings: (req, isDryRun, settings) => this.saveSettings(req, isDryRun, settings),
        });
    }

    async discover(config) {
        const hub = config.hubs?.[0];
        if (!hub?.url || !hub?.token) {
            this.activities = [];
            this.discoveryError = "Save a Hub URL and PAT, then reopen Settings to discover activities.";
            return;
        }
        try {
            const response = await new HarmonyClient(hub).activities();
            this.activities = Array.isArray(response.activities) ? response.activities : [];
            this.discoveryError = this.activities.length ? "" : "Hub returned no activities.";
            this.extension.record("info", `Discovered ${this.activities.length} Harmony-NG activities`);
        } catch (error) {
            this.activities = [];
            this.discoveryError = `Cannot discover activities: ${error.message}`;
            this.extension.record("error", this.discoveryError);
        }
    }

    getSettings(callback) {
        this.discover(this.extension.config)
            .finally(() => callback(this.layout(this.valuesFromConfig(this.extension.config))));
    }

    valuesFromConfig(config) {
        const hub = config.hubs?.[0] || {};
        const values = {
            hub_url: hub.url || "",
            hub_pat: "",
            bridge_token: "",
            bridge_port: config.bridge?.port || 9876,
        };
        for (let index = 0; index < MAX_MAPPINGS; index++) {
            const activity = hub.activities?.[index];
            const number = index + 1;
            values[`mapping_${number}_activity`] = activity?.id || "";
            values[`mapping_${number}_zone_id`] = activity?.zone_id || "";
            values[`mapping_${number}_zone`] = activity?.roon_zone_id
                ? { zone_id: activity.roon_zone_id, display_name: activity.roon_zone_name || activity.roon_zone_id }
                : null;
        }
        return values;
    }

    layout(values) {
        const activityValues = [{ title: "Not mapped", value: "" }].concat(
            this.activities.map(activity => ({ title: `${activity.name} (ID ${activity.id})`, value: String(activity.id) })),
        );
        const layout = [
            { type: "string", title: "Harmony-NG Hub URL", subtitle: "Example: http://192.168.0.17:8089", setting: "hub_url" },
            { type: "string", title: "Harmony-NG PAT", subtitle: "Leave blank to keep the saved PAT.", setting: "hub_pat" },
            { type: "string", title: "Bridge secret", subtitle: "Leave blank to keep the saved secret. Must match each Hub controller device.", setting: "bridge_token" },
            { type: "integer", title: "Bridge port", min: 1, max: 65535, setting: "bridge_port" },
        ];
        if (this.discoveryError) layout.push({ type: "string", title: "Discovery status", subtitle: this.discoveryError, setting: "discovery_status" });
        for (let index = 0; index < MAX_MAPPINGS; index++) {
            const number = index + 1;
            layout.push({ type: "dropdown", title: `Mapping ${number}: Harmony activity`, values: activityValues, setting: `mapping_${number}_activity` });
            layout.push({ type: "zone", title: `Mapping ${number}: Roon zone`, setting: `mapping_${number}_zone` });
            layout.push({ type: "string", title: `Mapping ${number}: controller zone ID`, subtitle: "Copy this value to the Hub plugin device zone_id field.", setting: `mapping_${number}_zone_id` });
        }
        return { values, layout, has_error: false };
    }

    configFromValues(values) {
        const current = this.extension.config;
        const existingHub = current.hubs?.[0] || {};
        const token = values.hub_pat?.trim() || existingHub.token || "";
        const bridgeToken = values.bridge_token?.trim() || current.bridge?.token || "";
        const activityNames = new Map(this.activities.map(activity => [String(activity.id), activity.name]));
        const previous = new Map((existingHub.activities || []).map(activity => [String(activity.id), activity]));
        const activities = [];
        for (let index = 0; index < MAX_MAPPINGS; index++) {
            const number = index + 1;
            const id = String(values[`mapping_${number}_activity`] || "").trim();
            const zone = values[`mapping_${number}_zone`];
            if (!id) continue;
            if (!zone?.zone_id) throw new Error(`Mapping ${number} needs a Roon zone`);
            const old = previous.get(id) || {};
            activities.push({
                ...old,
                id,
                name: activityNames.get(id) || old.name || `Harmony activity ${id}`,
                zone_id: String(values[`mapping_${number}_zone_id`] || old.zone_id || `activity-${id}`).trim(),
                roon_zone_id: zone.zone_id,
                roon_zone_name: zone.display_name || old.roon_zone_name || zone.zone_id,
            });
        }
        const config = {
            bridge: { host: current.bridge?.host || "0.0.0.0", port: Number(values.bridge_port), token: bridgeToken },
            hubs: [{ id: existingHub.id || "harmony-ng", url: String(values.hub_url || "").trim(), token, activities }, ...((current.hubs || []).slice(1))],
        };
        validateConfig(config);
        return config;
    }

    async saveSettings(req, isDryRun, settings) {
        try {
            const config = this.configFromValues(settings.values);
            const layout = this.layout(this.valuesFromConfig(config));
            req.send_complete("Success", { settings: layout });
            if (isDryRun) return;
            this.extension.roon.save_config("deep_harmony_ng", config);
            await this.extension.applyConfig(config);
            await this.discover(config);
            this.service.update_settings(this.layout(this.valuesFromConfig(config)));
        } catch (error) {
            const layout = this.layout(settings.values || {});
            layout.has_error = true;
            req.send_complete("NotValid", { settings: layout, error: error.message });
        }
    }
}

module.exports = { SettingsUi };
