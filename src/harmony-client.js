"use strict";

class HarmonyClient {
    constructor({ url, token, fetchImpl = global.fetch }) {
        this.baseUrl = url.replace(/\/$/, "");
        this.token = token;
        this.fetch = fetchImpl;
    }

    async request(path, options = {}) {
        const headers = { "Content-Type": "application/json", ...options.headers };
        if (this.token) headers.Authorization = `Bearer ${this.token}`;
        const response = await this.fetch(`${this.baseUrl}${path}`, { ...options, headers });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || `${response.status} ${response.statusText}`);
        return body;
    }

    activities() { return this.request("/api/activities"); }
    currentActivity() { return this.request("/api/activity"); }
    startActivity(activity) { return this.request("/api/activity", { method: "POST", body: JSON.stringify({ activity }) }); }
    powerOff() { return this.request("/api/poweroff", { method: "POST", body: JSON.stringify({}) }); }

    sendCommand({ deviceId, command, action = "tap", value }) {
        const payload = { deviceId, command, action, live: true };
        if (value !== undefined) payload.value = value;
        return this.request("/api/ir-send", { method: "POST", body: JSON.stringify(payload) });
    }
}

module.exports = { HarmonyClient };
