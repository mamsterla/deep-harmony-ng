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
            values[`mapping_${number}_zone`] = activity?.roon_zone_id || "";
        }
        return values;
    }

    layout(values) {
        const activityValues = [{ title: "Not mapped", value: "" }].concat(
            this.activities.map(activity => ({ title: `${activity.name} (ID ${activity.id})`, value: String(activity.id) })),
        );
        // Roon Settings has no native "zone" item type. Use a dropdown of transport
        // zones and retain configured zones while the transport subscription catches up.
        const zones = new Map();
        for (const zone of this.extension.zones?.values() || []) {
            if (zone?.zone_id) zones.set(zone.zone_id, zone.display_name || zone.zone_id);
        }
        for (const hub of this.extension.config.hubs || []) for (const activity of hub.activities || []) {
            if (activity.roon_zone_id && !zones.has(activity.roon_zone_id)) {
                zones.set(activity.roon_zone_id, activity.roon_zone_name || activity.roon_zone_id);
            }
        }
        const zoneValues = [{ title: "Select Roon zone", value: "" }].concat(
            [...zones.entries()]
                .sort(([, left], [, right]) => left.localeCompare(right))
                .map(([zoneId, name]) => ({ title: name, value: zoneId })),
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
            layout.push({ type: "dropdown", title: `Mapping ${number}: Roon zone`, values: zoneValues, setting: `mapping_${number}_zone` });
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
            const selectedZoneId = String(values[`mapping_${number}_zone`] || "").trim();
            if (!id) continue;
            if (!selectedZoneId) throw new Error(`Mapping ${number} needs a Roon zone`);
            const old = previous.get(id) || {};
            const zone = this.extension.zones?.get(selectedZoneId);
            if (!zone && old.roon_zone_id !== selectedZoneId) {
                throw new Error(`Mapping ${number} has an unknown Roon zone`);
            }
            activities.push({
                ...old,
                id,
                name: activityNames.get(id) || old.name || `Harmony activity ${id}`,
                zone_id: String(values[`mapping_${number}_zone_id`] || old.zone_id || `activity-${id}`).trim(),
                roon_zone_id: selectedZoneId,
                roon_zone_name: zone?.display_name || old.roon_zone_name || selectedZoneId,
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
