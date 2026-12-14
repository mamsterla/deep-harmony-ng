# Deep Harmony NG

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Deep Harmony NG connects [Roon](https://roon.app/) with [Harmony-NG](https://github.com/iranl/harmony-ng). It replaces the legacy Deep Harmony Roku/SSDP emulator with a native Harmony-NG plugin device placed directly in a Harmony activity.

> Community project. Not affiliated with Roon Labs, Logitech, Hattor Audio, or Harmony-NG.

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
cp config.example.json config.json
nano config.json
npm ci --omit=dev
npm test
node src/index.js
```

`config.json` is ignored by Git. Never commit Hub PATs or bridge tokens.

### Configuration

Example activity mapping:

```json
{
  "id": "9",
  "name": "Listen to Roon",
  "zone_id": "living-room",
  "roon_zone_id": "1601...",
  "roon_zone_name": "BACCH"
}
```

- `id`: actual Harmony-NG activity ID, from `GET /api/activities` or the Hub activity configuration.
- `zone_id`: local mapping name. Use the same value in the Hub plugin device configuration.
- `roon_zone_id`: stable Roon zone identifier. Prefer it over `roon_zone_name` when known.
- `roon_zone_name`: visible Roon zone name; used only if `roon_zone_id` is absent.

Generate a bridge token:

```sh
openssl rand -hex 32
```

For Harmony-NG, create an **admin PAT** in **System → User Accounts & Access Control → Personal Access Tokens**. Use the returned `pat_...` token in `hubs[].token`; do not use an account password.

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
