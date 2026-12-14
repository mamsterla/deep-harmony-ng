"use strict";

const http = require("node:http");

const TRANSPORT_ACTIONS = new Map([
    ["PowerOn", "play"], ["Play", "play"], ["Pause", "pause"], ["PlayPause", "playpause"],
    ["Stop", "stop"], ["Next", "next"], ["Previous", "previous"],
]);

class CommandBridge {
    constructor({ token, resolveZone, transport, onEvent = () => {} }) {
        this.token = token;
        this.resolveZone = resolveZone;
        this.transport = transport;
        this.onEvent = onEvent;
    }

    async dispatch(event) {
        const zone = this.resolveZone(event.zone_id);
        if (!zone) throw new Error(`Unknown zone_id: ${event.zone_id}`);
        const command = event.command;
        const output = zone.outputs?.[0];
        if (command === "VolumeUp") return this.transport.change_volume(output, "relative_step", 1);
        if (command === "VolumeDown") return this.transport.change_volume(output, "relative_step", -1);
        if (command === "Mute") return this.transport.mute(output, "toggle");
        if (command === "PowerOff") return this.transport.standby(output, {}, () => {});
        if (command === "SkipForward") return this.transport.seek(zone, "relative", 30);
        if (command === "SkipBack") return this.transport.seek(zone, "relative", -30);
        if (command === "Shuffle") return this.transport.change_settings(zone, { shuffle: !zone.settings?.shuffle });
        if (command === "AutoRadio") return this.transport.change_settings(zone, { auto_radio: !zone.settings?.auto_radio });
        if (command === "Loop") {
            const next = { disabled: "loop", loop: "loop_one", loop_one: "disabled" }[zone.settings?.loop || "disabled"];
            return this.transport.change_settings(zone, { loop: next });
        }
        const action = TRANSPORT_ACTIONS.get(command);
        if (!action) throw new Error(`Unsupported command: ${command}`);
        return this.transport.control(zone, action);
    }

    createServer() {
        return http.createServer(async (req, res) => {
            if (req.method !== "POST" || req.url !== "/v1/command") return respond(res, 404, { error: "not found" });
            if (req.headers["x-deep-harmony-token"] !== this.token) return respond(res, 401, { error: "unauthorized" });
            try {
                const event = await readJson(req);
                await this.dispatch(event);
                const message = `Bridge command: zone=${event.zone_id} command=${event.command} action=${event.action || "tap"}`;
                console.log(message);
                this.onEvent("info", message);
                respond(res, 202, { ok: true });
            } catch (error) {
                const message = `Bridge command failed: ${error.message}`;
                console.error(message);
                this.onEvent("error", message);
                respond(res, 400, { ok: false, error: error.message });
            }
        });
    }
}

function readJson(req) {
    return new Promise((resolve, reject) => {
        let body = "";
        req.on("data", chunk => {
            body += chunk;
            if (body.length > 16 * 1024) reject(new Error("request too large"));
        });
        req.on("end", () => {
            try { resolve(JSON.parse(body)); } catch { reject(new Error("invalid JSON")); }
        });
        req.on("error", reject);
    });
}
function respond(res, status, body) {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
}

module.exports = { CommandBridge };
