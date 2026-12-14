# Deep Harmony NG

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Deep Harmony NG connects [Roon](https://roon.app/) with [Harmony-NG](https://github.com/iranl/harmony-ng). It replaces the legacy Deep Harmony Roku/SSDP emulator with a native Harmony-NG plugin device placed directly in a Harmony activity.

> Community project. Not affiliated with Roon Labs, Logitech, or Harmony-NG.

## Features

- Harmony activity state as a Roon external source control.
- Roon source selection starts the mapped Harmony-NG activity; standby stops it.
- Harmony remote transport control: Play, Pause, Stop, Next, Previous, ±30-second seek, Shuffle, Loop, and Auto Radio.
- Native Harmony-NG plugin device. No Roku emulation, SSDP service, or cloud dependency.
- Multiple Hub/activity/Roon-zone mappings.
- Authenticated Hub-to-Raspberry-Pi bridge.

## Architecture

```text
Harmony remote / Harmony activity
                |
Harmony-NG Hub -- Unix-datagram IPC --> Deep Harmony NG Hub plugin
                                               |
                                     authenticated HTTP, port 9876
                                               |
Raspberry Pi: Node.js bridge + Roon extension --> Roon Core API
                |
                +--> Harmony-NG REST API: activity/source control
```

The Hub plugin forwards remote/activity commands to the Raspberry Pi. The Pi extension controls Roon through the supported Roon Node API.

## Requirements

- Harmony-NG 4.x Hub with plugin support.
- Raspberry Pi or other always-on Linux host with Node.js 18+.
- Roon Core reachable from the Pi.
- Harmony-NG Hub and Pi on the same LAN.
- Harmony-NG authentication enabled and an admin personal-access token (PAT) for the Pi bridge.

## Raspberry Pi installation

```sh
git clone https://github.com/mamsterla/deep-harmony-ng.git
cd deep-harmony-ng
npm ci --omit=dev
npm test
node src/index.js
```

No hand-written `config.json` is required. On first run, pair the extension in **Roon → Settings → Extensions**, then open its settings page.

### Guided configuration in Roon

1. Enter Harmony-NG Hub URL, for example `http://192.168.0.17:8089`.
2. Enter a dedicated Harmony-NG admin PAT.
3. Generate a bridge secret on the Pi:

   ```sh
   openssl rand -hex 32
   ```

4. Paste the bridge secret and select the bridge port (default `9876`), then save.
5. Reopen Roon Settings. The extension discovers Harmony-NG activities.
6. For each mapping, select a Harmony activity and a Roon zone. Set a controller zone ID such as `living-room`.
7. Use the same controller zone ID as the `zone_id` field in the Hub plugin device.

The extension stores its configuration locally in ignored `config.json`, together with Roon pairing state. Never commit or share this file.

For Harmony-NG, create an **admin PAT** in **System → User Accounts & Access Control → Personal Access Tokens**. Use the returned `pat_...` token; do not use an account password.

### systemd service

Find the Node binary path:

```sh
command -v node
```

Example `/etc/systemd/system/deep-harmony-ng.service`:

```ini
[Unit]
Description=Deep Harmony NG Roon extension
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/deep-harmony-ng
ExecStart=/usr/local/bin/node src/index.js
Restart=always
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

```sh
systemctl daemon-reload
systemctl enable --now deep-harmony-ng
journalctl -u deep-harmony-ng -f
```

Open **Roon → Settings → Extensions** and enable Deep Harmony NG on the intended Roon Core.

## Harmony-NG Hub plugin

### Build

The plugin must match Hub platform ABI:

| Hub platform | Toolchain | Make target |
| --- | --- | --- |
| `v4` / uClibc-ng 1.0.24 | Bootlin 2017.05 | default |
| `v4-time64` / uClibc-ng 1.0.59 | Bootlin 2026.08-1 | `TOOLCHAIN_VER=2026.08-1` |

Install the legacy toolchain for a `v4` Hub:

```sh
cd ../harmony-ng/build
curl -fLO https://toolchains.bootlin.com/downloads/releases/toolchains/mips32/tarballs/mips32--uclibc--stable-2017.05-toolchains-1-1.tar.bz2
mkdir -p toolchains
tar -xjf mips32--uclibc--stable-2017.05-toolchains-1-1.tar.bz2 \
  --exclude='mips32--uclibc--stable/share/terminfo/*' -C toolchains
```

Bootlin compilers are Linux x86-64 binaries. On Apple Silicon, build in Docker:

```sh
docker run --platform linux/amd64 --rm \
  -v "$(cd .. && pwd):/projects" \
  -w /projects/deep-harmony-ng/hub-plugin \
  ubuntu:22.04 sh -lc '
    apt-get update -qq && apt-get install -y -qq make &&
    make clean package
  '
```

On Linux x86-64:

```sh
cd hub-plugin
make package
```

The package is `hub-plugin/deep-harmony-ng.tar.gz`. It must contain `manifest.json` and `bin/deep_harmony_ng`.

### Install and configure

1. Harmony-NG Web UI → **Plugins** → upload `deep-harmony-ng.tar.gz`.
2. Device Studio → add **Deep Harmony NG Roon Controller**.
3. Set:

   ```text
   bridge_host:  Raspberry Pi LAN address, e.g. 192.168.0.16
   bridge_port:  9876
   bridge_token: exact config.json bridge.token
   zone_id:      local mapping ID, e.g. living-room
   ```

4. Add controller device to target Harmony activity.
5. Add controller `PowerOn` to activity start sequence and `PowerOff` to stop sequence if desired.

## Remote mappings

Map physical keys in the selected Harmony remote slot under the intended activity:

| Harmony key | Controller command | Roon action |
| --- | --- | --- |
| Play | `Play` | Play |
| Pause | `Pause` | Pause |
| Stop | `Stop` | Stop |
| Right | `Next` | Next track |
| Left | `Previous` | Previous track |
| Fast Forward | `SkipForward` | Seek +30 seconds |
| Rewind | `SkipBack` | Seek -30 seconds |
| Red | `Shuffle` | Toggle shuffle |
| Green | `Loop` | Cycle loop mode |
| Yellow | `AutoRadio` | Toggle Auto Radio |

Select both **Deep Harmony NG Roon Controller** and its command. Adding the device to an activity does not create physical button bindings automatically.

## Roadmap

### Configuration and setup

- Roon Settings UI for Hub URL, Harmony-NG PAT, bridge secret, and port.
- Discover Hub activities and Roon zones from the UI, then create mappings without hand-editing JSON.
- Connection tests that identify Hub authentication, bridge-token, activity-ID, and zone-mapping errors.

### Diagnostics and reliability

- Clear command, activity, Hub connection, and bridge-authentication logs.
- Roon Settings status view with last successful Hub poll and last controller command.
- Exportable redacted diagnostic report.

## Troubleshooting

### Extension does not appear in Roon

Confirm the service is running and that Pi and Roon Core are on the same LAN:

```sh
systemctl status deep-harmony-ng
journalctl -u deep-harmony-ng -f
```

### Activities are not listed in Roon Settings

Verify Hub URL and PAT, save settings, then reopen the settings page. The PAT requires the `admin` role. Confirm the Hub API responds from the Pi:

```sh
curl -H "Authorization: Bearer pat_..." http://HUB_IP:8089/api/activities
```

### Hub button does not control Roon

Check all of these:

- Hub plugin is running.
- Hub controller device `bridge_host`, `bridge_port`, `bridge_token`, and `zone_id` match Roon Settings.
- Activity start/stop sequences and physical button maps target the controller device and intended command.
- `journalctl -u deep-harmony-ng -f` shows either `Bridge command` or a precise bridge error.

### Hub plugin starts then crashes

Build the plugin for its reported platform. A `v4` Hub needs the 2017.05 toolchain; a `v4-time64` Hub needs 2026.08-1. A wrong uClibc ABI can cause immediate `SIGSEGV`.

### Security and distribution

- Guided PAT and bridge-secret setup.
- Documentation for token rotation, restrictive file permissions, and trusted-LAN firewall rules.
- Repeatable release packaging for the Pi extension and Harmony-NG plugin.

## Development

```sh
npm test
cd hub-plugin && make host
```

`make host` is a local C syntax/warning check only. It does not create a Hub-installable binary.

## Security how-to

### 1. Enable Harmony-NG authentication

In Harmony-NG Web UI, open **System → User Accounts & Access Control**. Create an admin account and enable **Require authentication** before connecting this extension.

### 2. Create a dedicated PAT

In the same page, create a personal-access token named `Deep Harmony NG` with the `admin` role. The extension needs admin access to start/stop activities and send configured device commands. Copy the `pat_...` value when it is shown; it is displayed only once.

Use that PAT only in `config.json`. Do not use an account password or share the PAT between unrelated integrations. Revoke and recreate it if the host is lost or compromised.

### 3. Generate a bridge secret

On the Pi:

```sh
openssl rand -hex 32
```

Set the result as `bridge.token` in `config.json`, then set the exact same value as `bridge_token` in every Deep Harmony NG controller device on the Hub. This token authorizes Hub-plugin requests to the Node bridge.

### 4. Protect local configuration and network access

```sh
chmod 600 /opt/deep-harmony-ng/config.json
```

Keep port `9876` on a trusted LAN only. Do not expose it to the internet or forward it on a router. Review every Hub plugin archive before upload: Harmony-NG plugins run as root on the Hub.

### 5. Rotate secrets

To rotate a bridge secret, generate a new one, update `config.json`, restart the Pi service, then update each Hub controller device. To rotate a PAT, create the new PAT, update `config.json`, restart the service, verify it works, then revoke the old PAT.

## Credits

- [Harmony-NG](https://github.com/iranl/harmony-ng) for local Hub firmware and plugin architecture.
- [Khazul Deep Harmony](https://github.com/Khazul/roon-extension-deep-harmony-release) for the original Roon/Harmony integration concept.
- [Roon Labs Node API](https://github.com/RoonLabs/node-roon-api).

## License

[MIT](LICENSE)
