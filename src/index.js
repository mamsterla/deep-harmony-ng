"use strict";

const { loadConfig, DEFAULT_PATH } = require("./config");
const { DeepHarmonyNg } = require("./roon-extension");

try {
    const extension = new DeepHarmonyNg(loadConfig());
    extension.start();
    console.log(`Deep Harmony NG started with ${DEFAULT_PATH}`);
} catch (error) {
    console.error(`Deep Harmony NG did not start: ${error.message}`);
    process.exitCode = 1;
}
