"use strict";

const RoonApi = require("node-roon-api");
const RoonApiStatus = require("node-roon-api-status");
const RoonApiTransport = require("node-roon-api-transport");
const RoonApiVolumeControl = require("node-roon-api-volume-control");
const RoonApiSourceControl = require("node-roon-api-source-control");
const { isConfigured } = require("./config");
const { HarmonyClient } = require("./harmony-client");
const { CommandBridge } = require("./command-bridge");
const { SettingsUi } = require("./settings-ui");

class DeepHarmonyNg {
    constructor(config) {
        this.config = config;
        this.core = undefined;
        this.zones = new Map();
        this.activityByZone = new Map();
        this.clients = new Map();
        this.events = [];

        this.roon = new RoonApi({
            extension_id: "org.deep-harmony-ng.controller",
            display_name: "Deep Harmony NG",
            display_version: "0.2.0",
            publisher: "Deep Harmony NG",
            email: "noreply@example.invalid",
            website: "https://github.com/mamsterla/deep-harmony-ng",
            core_paired: core => this.onCorePaired(core),
            core_unpaired: () => this.onCoreUnpaired(),
        });
        this.status = new RoonApiStatus(this.roon);
        this.volume = new RoonApiVolumeControl(this.roon);
        this.source = new RoonApiSourceControl(this.roon);
        this.settings = new SettingsUi(this);
        this.roon.init_services({
            required_services: [RoonApiTransport],
            provided_services: [this.status, this.volume, this.source, this.settings.service],
        });
        this.configureClients();
    }

    record(level, message) {
        const event = { at: new Date().toISOString(), level, message };
        this.events.push(event);
        if (this.events.length > 50) this.events.shift();
        return event;
    }

    start() {
        this.roon.start_discovery();
        if (isConfigured(this.config)) this.startBridge();
        else this.status.set_status("Setup required: open Roon Settings → Extensions → Deep Harmony NG", true);
    }

    configureClients() {
        this.clients = new Map((this.config.hubs || []).map(hub => [hub.id, new HarmonyClient(hub)]));
    }

    startBridge() {
        if (this.bridgeServer || !isConfigured(this.config)) return;
        this.bridgeServer = new CommandBridge({
            token: this.config.bridge.token,
            resolveZone: zoneId => this.resolveRoonZone(zoneId),
            transport: new Proxy({}, { get: (_target, property) => (...args) => {
                if (!this.core) throw new Error("Roon Core is not paired");
                return this.core.services.RoonApiTransport[property](...args);
            }}),
            onEvent: (level, message) => this.record(level, message),
        }).createServer();
        this.bridgeServer.listen(this.config.bridge.port, this.config.bridge.host || "0.0.0.0");
        this.record("info", `Bridge listening on ${this.config.bridge.host || "0.0.0.0"}:${this.config.bridge.port}`);
    }

    stopBridge() {
        if (!this.bridgeServer) return;
        this.bridgeServer.close();
        this.bridgeServer = undefined;
    }

    clearControls() {
        for (const entry of this.activityByZone.values()) {
            entry.sourceController?.destroy();
            entry.volumeController?.destroy();
        }
        this.activityByZone.clear();
    }

    async applyConfig(config) {
        clearInterval(this.pollTimer);
        this.stopBridge();
        this.clearControls();
        this.config = config;
        this.configureClients();
        this.startBridge();
        if (this.core) {
            this.registerControls();
            await this.refreshActivities();
            this.pollTimer = setInterval(() => this.refreshActivities(), 5000);
        }
        this.status.set_status("Configuration saved", false);
        this.record("info", "Configuration saved from Roon Settings");
    }

    onCorePaired(core) {
        this.core = core;
        const transport = core.services.RoonApiTransport;
        transport.subscribe_zones((_command, data) => this.captureZones(data));
        transport.get_zones((_error, data) => this.captureZones(data || {}));
        if (isConfigured(this.config)) {
            this.registerControls();
            this.refreshActivities();
            this.pollTimer = setInterval(() => this.refreshActivities(), 5000);
            this.status.set_status("Connected to Roon Core", false);
        }
    }

    onCoreUnpaired() {
        this.core = undefined;
        clearInterval(this.pollTimer);
        this.status.set_status("Roon Core unpaired", true);
        this.record("error", "Roon Core unpaired");
    }

    captureZones(data = {}) {
        const array = value => Array.isArray(value) ? value : [];
        for (const zone of [...array(data.zones), ...array(data.zones_added), ...array(data.zones_changed)]) {
            if (zone?.zone_id) this.zones.set(zone.zone_id, zone);
        }
    }

    resolveRoonZone(mappingId) {
        const entry = this.activityByZone.get(mappingId);
        if (!entry) return undefined;
        if (entry.activity.roon_zone_id) return this.zones.get(entry.activity.roon_zone_id);
        return [...this.zones.values()].find(zone => zone.display_name === entry.activity.roon_zone_name);
    }

    registerControls() {
        for (const hub of this.config.hubs) for (const activity of hub.activities) {
            if (this.activityByZone.has(activity.zone_id)) continue;
            const client = this.clients.get(hub.id);
            const sourceController = this.source.new_device({
                state: { control_key: `source:${hub.id}:${activity.id}`, display_name: activity.name, status: "deselected", supports_standby: true },
                standby: async req => complete(req, () => client.powerOff()),
                convenience_switch: async req => complete(req, () => client.startActivity(activity.id)),
            });
            let volumeController;
            if (activity.volume) {
                const volume = activity.volume;
                volumeController = this.volume.new_device({
                    state: { control_key: `volume:${hub.id}:${activity.id}`, display_name: activity.name, volume_type: "incremental" },
                    set_volume: async (req, _mode, value) => complete(req, async () => {
                        const command = value >= 0 ? volume.up_command : volume.down_command;
                        for (let i = 0; i < Math.min(Math.abs(Math.round(value)), 20); i++) {
                            await client.sendCommand({ deviceId: volume.device_id, command });
                        }
                    }),
                    set_mute: async req => complete(req, () => client.sendCommand({ deviceId: volume.device_id, command: volume.mute_command })),
                });
            }
            this.activityByZone.set(activity.zone_id, { hub, activity, sourceController, volumeController });
        }
    }

    async refreshActivities() {
        for (const [hubId, client] of this.clients) {
            try {
                const current = await client.currentActivity();
                for (const entry of this.activityByZone.values()) {
                    if (entry.hub.id !== hubId) continue;
                    entry.sourceController.update_state({ status: current.activity === entry.activity.id ? "selected" : "deselected" });
                }
            } catch (error) {
                const message = `Cannot reach Harmony-NG Hub ${hubId}: ${error.message}`;
                this.status.set_status(message, true);
                this.record("error", message);
            }
        }
    }
}

async function complete(req, operation) {
    try { await operation(); req.send_complete("Success"); }
    catch (error) { req.send_complete("Failed", { error: error.message }); }
}

module.exports = { DeepHarmonyNg };
