---
title: "Getting started with llama-swap"
description: "Install llama-swap, switch between eight Strata profiles and optionally share the model API on a trusted LAN."
date: 2026-12-24 01:05:00 +0100
step: 23
short: Getting started with llama-swap
stage: routing
permalink: /localllm/setup/llama-swap/
---

{% include chapter.html %}

With llama-swap, a client can use one server address for several models. The model ID in each request selects a Strata launch command. Each command starts Strata with one of the profiles prepared in the previous chapters. The [architecture diagram](/localllm/architecture/) shows where the router sits.

## Choose the Linux package

Run these commands in Bash on Ubuntu.

```bash
type -a llama-swap
dpkg --print-architecture
```

The first command lists every definition of `llama-swap` that Bash can find, including aliases and executables on `PATH`. On a fresh system, “not found” is expected. If a command already exists, check its location before installing a second copy.

The second command identifies the CPU architecture. The example below is for `amd64`, the name Ubuntu uses for x86-64 on both Intel and AMD processors. The GPU model has no bearing on the choice of router package.

## Download and verify v286

The [v286 release](https://github.com/mostlygeek/llama-swap/releases/tag/v286) includes a prebuilt Linux executable. Use the existing Strata checkout as a temporary workspace for the archive.

```bash
cd ~/strata
mkdir -p build-tools
pkg=llama-swap_286_linux_amd64.tar.gz
curl -fL -o "build-tools/$pkg" "https://github.com/mostlygeek/llama-swap/releases/download/v286/$pkg"
```

Compare the archive with the SHA-256 digest published for this release asset.

```bash
printf '%s  %s\n' b92b461f4b2603f894e916acddfb6199b47a742407bcfde4354c130b0c237d1a "build-tools/$pkg" | sha256sum -c -
```

Continue only if the result ends in `OK`. The digest applies to this exact archive. A different version or architecture requires the corresponding digest from its release page.

## Install the executable for your user

List the archive contents without extracting them.

```bash
tar -tzvf "build-tools/$pkg"
```

Look for the entry named `llama-swap` at the root of the archive. Its permissions start with `-rwxr-xr-x`. The `x` bits indicate that the file is executable. The other entries include documentation and release notes.

Bash searches the directories in `PATH` for executable commands. Ubuntu uses `~/.local/bin` for programs installed by the current user. Extract just the executable there, without `sudo`.

```bash
mkdir -p "$HOME/.local/bin"
tar -xzkf "build-tools/$pkg" -C "$HOME/.local/bin" llama-swap
```

The `-x` option extracts files, `-z` handles gzip compression, and `-f` names the archive. The `-k` option protects an existing installation from being overwritten. The directory after `-C` is the destination. The final argument selects the single file to extract.

```bash
command -v llama-swap
llama-swap -version
```

The path should end in `/.local/bin/llama-swap` and the version should be 286. If Bash cannot find the command after you create the directory, run `export PATH="$HOME/.local/bin:$PATH"` in the current terminal and repeat the two checks.

## Route requests to Nano

Use your [Nano profile](/localllm/setup/server/nano/) and the [private directory](/localllm/setup/checkpoints/#prepare-private-storage) from the previous chapter. One `models/config.yaml` handles ordinary requests and conversations with managed checkpoints. Strata reads the JSON file for the GPU layout, model weights and inference settings. The llama-swap YAML file maps the model ID a client sends to the command that starts that server.

```bash
cd ~/strata
vi models/config.yaml
```

Each `--config` path must point to a profile you already tested. The examples use `run-dual-tuned.json`. If you skipped tuning, use `run.json` for one GPU or `run-dual.json` for two. The YAML validator does not check whether those files exist.

```yaml
healthCheckTimeout: 300
unloadTimeout: 120
captureBuffer: 0

models:
  mistral-5-nano:
    capabilities:
      in: [text, image]
      out: [text]
    env:
      - "STRATA_SESSION_ENGINE=nano"
      - "STRATA_SESSION_DIR=${env.PWD}/state/sessions/router"
    cmd: >-
      terminal/.venv/bin/python -B terminal/serve/server.py
      --engine strata
      --config models/nemochonk-nano-95b-a7b/run-dual-tuned.json
      --host 127.0.0.1
      --port ${PORT}
      --offline
```

Use spaces for indentation. YAML folds the lines under `cmd: >-` into one command and strips the final newline. Start llama-swap from the Strata checkout so the relative paths resolve correctly.

- `mistral-5-nano` matches `model_name` in the Strata profile. Use this ID in the client's `model` field.
- [`capabilities`](https://github.com/mostlygeek/llama-swap/blob/v286/docs/config.example.yaml#L747-L770) tells clients that Nano accepts text and images and returns text. The Strata profile supplies the actual image reader. In a text-only profile, use `in: [text]`.
- `STRATA_SESSION_ENGINE` identifies the engine family. All eight entries use the same `STRATA_SESSION_DIR`. The router expands `${env.PWD}` to the directory you started it from. Leave the expression in the YAML as written.
- Leave `${PORT}` exactly as written. llama-swap assigns the internal port and forwards requests to Strata on that port. Clients connect to the router's own listening port.
- `healthCheckTimeout` gives Strata up to 300 seconds to become ready. The default is 120 seconds. If the server reports loading progress, each change restarts the timer. The [default health check](https://github.com/mostlygeek/llama-swap/blob/v286/docs/config.example.yaml) uses `/health`, which Strata already serves.
- `unloadTimeout` gives the outgoing server up to 120 seconds to save its checkpoint and exit before the next model starts.
- `captureBuffer: 0` disables the router’s request and response capture buffer. The [restore test](/localllm/setup/switch-test/) sends a private conversation identifier in the request body. It is separate from the LAN API key.

Strata translates the two environment variables into Nano’s native `--park-dir` argument. If you previously added `--park-dir` or `--park` to the Nano JSON profile, remove that option and its value before starting the router. Strata rejects conflicting settings.

Save the file and validate it.

```bash
llama-swap -config models/config.yaml -validate
```

Expect `config is valid: 1 model(s), 0 peer(s)`. This checks the router configuration without running the launch command. The first inference request will test the executable and the Strata profile.

## Start the router

The local model tests use `127.0.0.1:18080` without an API key. They also work with [LAN access](#optional-access-from-a-trusted-lan) enabled. If the router is already running, skip to [the model list](#compare-available-and-running-models).

In the first terminal, run the router in the foreground.

```bash
cd ~/strata
llama-swap -config models/config.yaml -listen 127.0.0.1:18080
```

Binding to `127.0.0.1` limits access to this computer. Keep this terminal open for the router and Strata logs. In a second terminal, check the router from any directory.

```bash
curl --noproxy 127.0.0.1 -fsS http://127.0.0.1:18080/health
```

An `OK` response confirms that llama-swap is listening. With this configuration Nano stays unloaded until a client requests it. The router will then start Strata and check its health on the internal port.

## Compare available and running models

In a second terminal, query the router. These checks work from any directory.

```bash
base=http://127.0.0.1:18080
curl --noproxy '*' -fsS "$base/v1/models" | jq '.data[] | {id, status, architecture}'
curl --noproxy '*' -fsS "$base/running" | jq
```

The OpenAI-compatible `/v1/models` endpoint lists the model IDs a client can request. On a fresh start, look for `mistral-5-nano` with `status.value` set to `unloaded`. Check that `architecture.input_modalities` includes both `text` and `image`. The llama-swap endpoint `/running` lists the models the router is running. Before the first model request it returns `{"running":[]}`. If you are checking an existing service, you may already see a loaded model. Neither query starts an engine.

## Send the first request

Send the [arithmetic test](/localllm/setup/server/nano/#verify-the-loaded-model) to the router. The `model` value selects the matching entry in `models/config.yaml`. The first request includes the time it takes to load Nano.

{% include chat-request.md port=18080 model="mistral-5-nano" %}

Check the running model on the router.

```bash
curl --noproxy '*' -fsS http://127.0.0.1:18080/running | jq
```

With `stream` set to `false`, the server returns the complete reply at once. Expect `42`, a finish reason of `stop` and a running model named `mistral-5-nano`.

## Check image input through the router

In the `/running` response, look for `state` set to `ready`. The `cmd` field shows the actual Strata profile and the port assigned in place of `${PORT}`.

The image test uses the Strata icon. Set `model` to the same ID as in the text test.

{% include chat-request.md port=18080 model="mistral-5-nano" image=true %}

Compare the answer with the icon. Look for three horizontal bars on a dark background, with a longer green bar between two white ones.

## Switch between Nano and Qwen4

Stop the router with **Ctrl+C** in the first terminal and wait for it to exit. Open `models/config.yaml` again from the Strata checkout. Append the following entry under the existing `models` key. The two spaces before the Qwen4 ID put it at the same level as `mistral-5-nano`.

```yaml
  qwen4-35b-a3b-ud-q4_k_xl:
    capabilities:
      in: [text, image]
      out: [text]
    env:
      - "STRATA_SESSION_ENGINE=qwen4"
      - "STRATA_SESSION_DIR=${env.PWD}/state/sessions/router"
    cmd: >-
      terminal/.venv/bin/python -B terminal/serve/server.py
      --engine strata
      --config models/qwen4-35b-a3b/run-dual-tuned.json
      --host 127.0.0.1
      --port ${PORT}
      --offline --lazy
```

Use the [Qwen4 profile](/localllm/setup/server/qwen4/) you tested directly. The example uses two GPUs and DFlash2. Change the JSON filename if you used a different layout. With `--lazy`, Strata starts its HTTP server before loading Qwen4. The first chat request loads the weights, so a successful health check alone cannot confirm that the model fits in memory.

The [two-GPU Qwen4 profile](/localllm/setup/server/qwen4/#two-gpus) uses `--peer-prefill-rows 0`, which keeps it compatible with managed checkpoints.

Validate the combined file before restarting the router.

```bash
llama-swap -config models/config.yaml -validate
```

Expect `config is valid: 2 model(s), 0 peer(s)`. [Start the router again](#start-the-router), then [list the available models](#compare-available-and-running-models) in the second terminal. Both IDs should appear before the first prompt.

Repeat the [arithmetic request](#send-the-first-request) three times. Change only the `model=` line in the Bash example. After each response, query `/running` to see which server is active.

| Request | Model ID | Expected result |
|---|---|---|
| 1 | `mistral-5-nano` | Nano starts. |
| 2 | `qwen4-35b-a3b-ud-q4_k_xl` | Nano stops and Qwen4 starts. |
| 3 | `mistral-5-nano` | Qwen4 stops and Nano starts again. |

Each request should return `42`. With the [default swap policy](https://github.com/mostlygeek/llama-swap/blob/v286/docs/config.example.yaml), only the requested model should appear in `/running` after each switch. These requests omit `prompt_cache_key`, so the engines have no conversation slot to save. The [restore test](/localllm/setup/switch-test/) adds the key and checks how many input tokens each returning engine reuses.

## Add the other six models

Stop the router before editing `models/config.yaml`. Append the entries for the profiles you prepared. The examples below use the tuned two-GPU profiles. Keep each `--config` path consistent with the JSON file you tested. All Strata servers listen on the loopback interface, even if you later share the router on your LAN.

```yaml
  ornith-1.5-35b-a3b-q4_k_m:
    capabilities:
      in: [text, image]
      out: [text]
    env:
      - "STRATA_SESSION_ENGINE=ornith"
      - "STRATA_SESSION_DIR=${env.PWD}/state/sessions/router"
    cmd: >-
      terminal/.venv/bin/python -B terminal/serve/server.py
      --engine strata
      --config models/ornith-1.5-35b-a3b/run-dual-tuned.json
      --host 127.0.0.1
      --port ${PORT}
      --offline --lazy

  inkling-2-mini-sq-20:
    capabilities:
      in: [text, image]
      out: [text]
    env:
      - "STRATA_SESSION_ENGINE=inkling"
      - "STRATA_SESSION_DIR=${env.PWD}/state/sessions/router"
    cmd: >-
      terminal/.venv/bin/python -B terminal/serve/server.py
      --engine strata
      --config models/inkling-2-mini/run-dual-tuned.json
      --host 127.0.0.1
      --port ${PORT}
      --offline

  tess-4.5-26b-a3b:
    capabilities:
      in: [text, image]
      out: [text]
    env:
      - "STRATA_SESSION_ENGINE=tess"
      - "STRATA_SESSION_DIR=${env.PWD}/state/sessions/router"
    cmd: >-
      terminal/.venv/bin/python -B terminal/serve/server.py
      --engine strata
      --config models/tess-4.5-26b-a3b/run-dual-tuned.json
      --host 127.0.0.1
      --port ${PORT}
      --offline

  comet-60b-a12b:
    capabilities:
      in: [text]
      out: [text]
    env:
      - "STRATA_SESSION_ENGINE=comet"
      - "STRATA_SESSION_DIR=${env.PWD}/state/sessions/router"
    cmd: >-
      terminal/.venv/bin/python -B terminal/serve/server.py
      --engine strata
      --config models/comet-60b-a12b/run-dual-tuned.json
      --host 127.0.0.1
      --port ${PORT}
      --offline

  hy4-flash:
    capabilities:
      in: [text, image]
      out: [text]
    env:
      - "STRATA_SESSION_ENGINE=hy4"
      - "STRATA_SESSION_DIR=${env.PWD}/state/sessions/router"
    cmd: >-
      terminal/.venv/bin/python -B terminal/serve/server.py
      --engine strata
      --config models/hy4-flash/run-dual-tuned.json
      --host 127.0.0.1
      --port ${PORT}
      --offline

  muse-glimmer-1.5-30b-q4_k_m:
    capabilities:
      in: [text, image]
      out: [text]
    env:
      - "STRATA_SESSION_ENGINE=muse"
      - "STRATA_SESSION_DIR=${env.PWD}/state/sessions/router"
    cmd: >-
      terminal/.venv/bin/python -B terminal/serve/server.py
      --engine strata
      --config models/muse-glimmer-1.5-30b/run-dual-tuned.json
      --host 127.0.0.1
      --port ${PORT}
      --offline
```

Run `llama-swap -config models/config.yaml -validate`. With all eight entries, expect `config is valid: 8 model(s), 0 peer(s)`. Start the router again. Check the model list, then replace the `model=` line in both tests with each new ID. Skip the image request for Comet, which accepts text only.

## Optional access from a trusted LAN

Keep Pi and all eight Strata servers on localhost. To let another computer use the models, expose only llama-swap on port `18080`. The same router handles both kinds of traffic.

| Client | Model requests | Administration |
|---|---|---|
| Localhost (`127.0.0.1` or `::1`) | No key required | Allowed |
| LAN (`192.168.0.0/16`) | Valid Pi key required | Denied |
| Other addresses | Denied | Denied |

The router listens on all interfaces. Its health endpoint stays public. Limit inbound TCP port `18080` to your trusted network at the firewall. HTTP transmits credentials and prompts in clear text. Use a VPN or TLS across untrusted networks.

### Configure access

Stop the foreground router with **Ctrl+C**. Keep `--host 127.0.0.1` in every Strata command. Only llama-swap needs to reach those ports.

```bash
cd ~/strata
mkdir -p models/lan
vi models/lan/access.yaml
```

Save the following policy. Adjust `192.168.0.0/16` to your client subnet if needed.

```yaml
auth:
  - use: authFile
    settings:
      path: "${env.PWD}/models/pi-clients.yaml"
  - use: anonymous

grants:
  - use: rules
    settings:
      rules:
        - when: "sourceIP(127.0.0.1/32) | sourceIP(::1/128)"
          grants: [operator, inference, {model: "**"}]
        - when: "sourceIP(192.168.0.0/16) & keyName(pi)"
          grants: [inference, {model: "**"}]

security:
  cors:
    allowedOrigins: ["http://127.0.0.1:18080", "http://localhost:18080"]
```

The `anonymous` hook accepts requests without credentials. The first rule grants them access only on loopback. The second requires both a LAN source address and the key named `pi`. Use a direct connection to llama-swap. A local reverse proxy could make remote clients appear local.

### Generate a key for Pi

Pi and llama-swap share a single key for all eight models. Pi stores the key in `auth.json`. The router stores its SHA-256 digest in `pi-clients.yaml`.

**1. Prepare the two files.** Close Pi. These commands create the files if needed and restrict access to your account.

```bash
cd ~/strata
mkdir -p ~/.pi/agent
touch ~/.pi/agent/auth.json models/pi-clients.yaml
chmod 600 ~/.pi/agent/auth.json models/pi-clients.yaml
vi ~/.pi/agent/auth.json
```

Leave `YOUR_KEY` in place. If you already have other providers, add just the `strata` entry to the existing JSON object.

```json
{
  "strata": {
    "type": "api_key",
    "key": "YOUR_KEY"
  }
}
```

```bash
vi models/pi-clients.yaml
```

Keep this file outside `models/lan` so only the `authFile` hook reads it. Leave `YOUR_DIGEST` in place too.

```yaml
keys:
  - name: pi
    key: sha256:YOUR_DIGEST
    grants: [skipCapture]
```

**2. Generate and insert the key.** Run this block once in Bash. It checks both placeholders before editing either file.

```bash
(
  set -eo pipefail
  jq -e '.strata.key == "YOUR_KEY"' ~/.pi/agent/auth.json >/dev/null
  grep -q 'sha256:YOUR_DIGEST' models/pi-clients.yaml

  key=$(openssl rand -hex 32)
  digest=$(printf '%s' "$key" | sha256sum | cut -d' ' -f1)
  sed -i -f - ~/.pi/agent/auth.json <<< "s/YOUR_KEY/$key/"
  sed -i "s/YOUR_DIGEST/$digest/" models/pi-clients.yaml
)
```

[OpenSSL](https://docs.openssl.org/3.5/man1/openssl-rand/) generates 32 random bytes as 64 hexadecimal characters. `printf` passes those characters to `sha256sum` without a newline. The first `sed` reads its replacement from standard input so the key stays out of the process list. The parentheses keep both variables local to this block.

The [router](https://github.com/mostlygeek/llama-swap/blob/v286/docs/kb/guides/api-integration/api-keys-and-auth.md) checks the key against the stored digest. If you run Pi on another computer, securely transfer only the `strata` entry to that user’s `~/.pi/agent/auth.json` and set the file permissions to `600`.

### Start and check the LAN listener

Keep `-config-dir models/lan` on both commands. Without the access policy the default router accepts requests without a key. Run the entire block so the file check runs before startup.

```bash
cd ~/strata
test -s models/lan/access.yaml &&
  llama-swap -config models/config.yaml -config-dir models/lan -validate &&
  llama-swap -config models/config.yaml -config-dir models/lan -listen :18080
```

In a second terminal on the server, find the IPv4 address of your Ethernet or Wi-Fi interface.

```bash
ip -br -4 addr show up scope global
```

**Check `LAN_IP` before sending the key.** If your server has a different address, change only the first line. This request lists the models without loading them.

```bash
LAN_IP=192.168.5.100

jq -er '"Authorization: Bearer " + .strata.key' ~/.pi/agent/auth.json |
  curl --noproxy '*' -sS --fail-with-body --max-time 5 -H @- \
    "http://$LAN_IP:18080/v1/models" |
  jq -r 'if .error then error(.error.message) else .data[].id end'
```

Expect one ID per configured model. On the LAN, a missing key returns `403` and a wrong key returns `401`. Continue using the [local text](#send-the-first-request) and [image tests](#check-image-input-through-the-router) on the server.

## Optional manual start with systemd

A [systemd user service](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html) lets you close the terminal after starting llama-swap. It runs under your account. The router starts Strata when the first request arrives and replaces the running model when you select another one. Pi runs separately in your project directory.

### Create the service

Stop the foreground router with **Ctrl+C**. From any directory, create the unit file.

```bash
mkdir -p ~/.config/systemd/user
vi ~/.config/systemd/user/strata.service
```

This version uses the loopback listener. It assumes you installed llama-swap in `~/.local/bin` and cloned Strata into `~/strata`.

```ini
[Unit]
Description=Strata model router (llama-swap)

[Service]
Type=exec
WorkingDirectory=%h/strata
Environment=PWD=%h/strata
UMask=0077
ExecStartPre=%h/.local/bin/llama-swap -config models/config.yaml -validate
ExecStart=%h/.local/bin/llama-swap -config models/config.yaml -listen 127.0.0.1:18080
ExecStartPost=curl --noproxy "*" -fs --retry 10 --retry-connrefused --retry-delay 1 --max-time 2 http://127.0.0.1:18080/health
KillMode=mixed
KillSignal=SIGINT
TimeoutStopSec=150s
```

- `%h` expands to your home directory. `WorkingDirectory` resolves the relative paths in the model commands. Setting `PWD` to the same directory lets llama-swap expand `${env.PWD}` in the YAML.
- `ExecStartPre` validates the configuration. `ExecStartPost` waits for the router’s health endpoint. A successful start means the router can accept requests. Model loading has its own health check.
- [`KillMode=mixed`](https://www.freedesktop.org/software/systemd/man/latest/systemd.kill.html) sends the initial interrupt to llama-swap alone. The router can then shut down Strata in order, giving the engine time to save an eligible checkpoint. The 150-second stop timeout leaves 30 seconds beyond the configured `unloadTimeout`.
- The unit has no `[Install]` section. It stays manual across reboots and logins. Closing a terminal is different from ending your last login session, which can stop user services.

### Enable LAN access in the service

If you completed the [LAN setup](#optional-access-from-a-trusted-lan), replace the `ExecStartPre` and `ExecStart` lines with the three lines below. The first check stops startup if the policy file is missing or empty. Keep the local `ExecStartPost` health check.

```ini
ExecStartPre=test -s models/lan/access.yaml
ExecStartPre=%h/.local/bin/llama-swap -config models/config.yaml -config-dir models/lan -validate
ExecStart=%h/.local/bin/llama-swap -config models/config.yaml -config-dir models/lan -listen :18080
```

### Start and check the service

```bash
systemctl --user daemon-reload
systemctl --user start strata
systemctl --user status strata --no-pager
```

Look for `active (running)` and `static`. The first describes the running process. The second means the unit has no installation instructions for automatic startup. Run the [local checks](#compare-available-and-running-models). If you enabled LAN access, also [verify the key](#start-and-check-the-lan-listener).

Follow the service log in any terminal. **Ctrl+C** here closes the log viewer and leaves llama-swap running.

```bash
journalctl --user -u strata -f
```

### Restart or stop

After editing the service file, run `systemctl --user daemon-reload` before restarting. For changes to `models/config.yaml`, a restart alone reloads the configuration.

```bash
systemctl --user restart strata
```

To stop the router and its active model, run this command and wait for it to return.

```bash
systemctl --user stop strata
```
