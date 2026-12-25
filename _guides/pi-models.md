---
title: "Configuring Pi for local models with llama-swap"
short: Pi models
description: "Connect Pi to eight local models, select a default and verify a request through llama-swap."
date: 2026-12-24 10:20:00 +0100
step: 26
stage: pi
permalink: /localllm/setup/pi-models/
---

{% include chapter.html %}

Pi uses one provider called `strata` for all eight models. It sends a model ID to llama-swap, which starts the corresponding Strata profile. GPU placement, draft models and sampling defaults stay in [Strata](/localllm/setup/server-basics/).

## Choose the address

On the server, keep `http://127.0.0.1:18080/v1` even when you enable [LAN access](/localllm/setup/llama-swap/#optional-access-from-a-trusted-lan). Pi sends requests to `/v1/chat/completions`.

- **Local setup only.** Keep `"apiKey": "offline"` as a placeholder for Pi. The local-only router ignores it.
- **LAN access enabled.** Pi reads the [saved key](/localllm/setup/llama-swap/#generate-a-key-for-pi) from `~/.pi/agent/auth.json`. The router accepts local requests without credentials but rejects an invalid key, including `offline`. On a second computer, set `baseUrl` to `http://192.168.5.100:18080/v1`, using your server’s LAN address.

## Register the models

Open the user configuration directory created during [installation](/localllm/setup/pi/).

```bash
cd ~/.pi/agent
vi models.json
```

**Automatic LRU checkpoint management requires the [dlaszlo/strata fork](https://github.com/dlaszlo/strata).** If you use upstream Strata, omit the `X-Strata-Checkpoints` header and the `promptCacheKeyMode` setting. The other provider settings work independently of this feature.

For a new file, copy the complete JSON below. If you already use other providers, add just the `strata` entry inside `providers`. Keep only the entries you added to `models/config.yaml`. Each `id` must match its router entry. The display names can differ. If you enabled LAN access, remove the `"apiKey": "offline",` line before saving.

```json
{
  "providers": {
    "strata": {
      "baseUrl": "http://127.0.0.1:18080/v1",
      "api": "openai-completions",
      "apiKey": "offline",
      "headers": {"X-Strata-Checkpoints": "lru"},
      "compat": {
        "promptCacheKeyMode": "enabled",
        "supportsDeveloperRole": false,
        "supportsReasoningEffort": true,
        "supportsStore": false
      },
      "models": [
        {
          "id": "mistral-5-nano",
          "name": "Mistral 5 Nano",
          "input": ["text", "image"],
          "contextWindow": 262144,
          "maxTokens": 65536,
          "reasoning": true,
          "thinkingLevelMap": {
            "off": null, "minimal": null, "low": "low", "medium": null,
            "high": "high", "xhigh": null, "max": "max"
          }
        },
        {
          "id": "qwen4-35b-a3b-ud-q4_k_xl",
          "name": "Qwen4 35B A3B",
          "input": ["text", "image"],
          "contextWindow": 262144,
          "maxTokens": 65536,
          "reasoning": true,
          "thinkingLevelMap": {
            "off": "none", "minimal": null, "low": "low", "medium": null,
            "high": "high", "xhigh": "xhigh", "max": null
          }
        },
        {
          "id": "ornith-1.5-35b-a3b-q4_k_m",
          "name": "Ornith 1.5 35B A3B",
          "input": ["text", "image"],
          "contextWindow": 262144,
          "maxTokens": 65536,
          "reasoning": true,
          "thinkingLevelMap": {
            "off": "none", "minimal": null, "low": null, "medium": null,
            "high": "high", "xhigh": null, "max": null
          }
        },
        {
          "id": "inkling-2-mini-sq-20",
          "name": "Inkling 2 Mini",
          "input": ["text", "image"],
          "contextWindow": 262144,
          "maxTokens": 65536,
          "reasoning": true,
          "thinkingLevelMap": {
            "off": "none", "minimal": "minimal", "low": "low", "medium": "medium",
            "high": "high", "xhigh": "xhigh", "max": null
          }
        },
        {
          "id": "tess-4.5-26b-a3b",
          "name": "Tess 4.5 26B A3B",
          "input": ["text", "image"],
          "contextWindow": 262144,
          "maxTokens": 65536,
          "reasoning": true,
          "thinkingLevelMap": {
            "off": "none", "minimal": "minimal", "low": "low", "medium": "medium",
            "high": "high", "xhigh": "xhigh", "max": null
          }
        },
        {
          "id": "comet-60b-a12b",
          "name": "Comet 60B A12B",
          "input": ["text"],
          "contextWindow": 262144,
          "maxTokens": 65536,
          "reasoning": true,
          "thinkingLevelMap": {
            "off": "none", "minimal": null, "low": null, "medium": "medium",
            "high": "high", "xhigh": null, "max": null
          }
        },
        {
          "id": "hy4-flash",
          "name": "Tencent Hy4-Flash",
          "input": ["text", "image"],
          "contextWindow": 262144,
          "maxTokens": 65536,
          "reasoning": true,
          "thinkingLevelMap": {
            "off": "none", "minimal": null, "low": null, "medium": null,
            "high": "high", "xhigh": null, "max": "max"
          }
        },
        {
          "id": "muse-glimmer-1.5-30b-q4_k_m",
          "name": "Muse Glimmer 1.5 30B",
          "input": ["text", "image"],
          "contextWindow": 262144,
          "maxTokens": 65536,
          "reasoning": true,
          "thinkingLevelMap": {
            "off": null, "minimal": null, "low": "low", "medium": "medium",
            "high": "high", "xhigh": "xhigh", "max": null
          }
        }
      ]
    }
  }
}
```

### Conversation IDs and checkpoints

Two provider settings apply to all eight models. In `compat`, `"promptCacheKeyMode": "enabled"` tells Pi to include its session ID as `prompt_cache_key`. In `headers`, `"X-Strata-Checkpoints": "lru"` asks the Strata fork to manage [four checkpoint slots](/localllm/setup/pi-checkpoints/). No Pi extension is needed.

**Checkpoints can remain on the server after Pi exits**, including for the short `--no-session` tests below. Use these settings only with a trusted server. Omit both entries to skip automatic disk checkpoints.

### Context and output

All eight profiles use **256K (262,144 tokens)**. Pi uses `contextWindow` to track the space available for messages, tool results, images and the reply. The corresponding Strata profile sets the actual capacity. Setting a larger number in Pi cannot increase it.

The `maxTokens` setting allows up to 65,536 tokens per reply, including reasoning and tool calls. The reply must also fit in the remaining context window.

### Reasoning levels

The [Pi provider options](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/models-configuration.md) under `compat` keep system instructions in the `system` role, enable `reasoning_effort` and omit the `store` field.

Each `thinkingLevelMap` translates the levels in Pi’s selector into values for Strata. A `null` entry hides a level. Where the template supports it, Pi maps `off` to `none`. The choices reflect distinct prompts produced by the installed chat templates. For example, Ornith has a single enabled mode, so only `off` and `high` appear. Nano offers `low`, `high` and `max`. The amount of reasoning generated still depends on the model and task.

## Set the default for new sessions

```bash
vi settings.json
```

For a new file, use the JSON below. Otherwise merge these fields into your existing preferences. If you skipped Nano, set `defaultModel` to an ID from your catalog.

```json
{
  "defaultProvider": "strata",
  "defaultModel": "mistral-5-nano",
  "defaultThinkingLevel": "high"
}
```

## Verify the catalog and send a request

```bash
pi --offline --list-models strata
```

Pi lists the configured models without loading them. Each row should show `262.1K` for context and `65.5K` for output. In the full setup, Comet is the only model with `no` in the `images` column.

Start the [user service](/localllm/setup/llama-swap/#optional-manual-start-with-systemd) with `systemctl --user start strata` or run [llama-swap in a terminal](/localllm/setup/llama-swap/#start-the-router). Use the listener that matches `baseUrl`. The first request uses the default model. The second selects Muse Glimmer for one request. Substitute another configured ID after `strata/` if you skipped Muse, or omit the second request for a single model.

```bash
prompt="Return only the integer result of 17 + 25."
pi --offline --no-session --no-tools -p "$prompt"
pi --offline --no-session --no-tools --model strata/muse-glimmer-1.5-30b-q4_k_m -p "$prompt"
```

Each reply should contain `42`. The first request to each model includes its load time. In Pi, `--offline` skips startup network checks. The prompt still goes to the configured endpoint. These tests disable tools and session recording.

## Verify a tool call

Check that Pi can read a project file and return its contents to the model. This test enables only the built-in `read` tool and disables MCP. The JSON event stream shows whether a read actually ran.

```bash
cd ~/strata
pi --offline --no-session --no-mcp --tools read --mode json -p \
  "Use read to open terminal/requirements.txt. Return only the jinja2 version." |
  jq -r 'if .type == "tool_execution_end" then {toolName, isError}
         elif .type == "message_end" and .message.role == "assistant"
         then .message.content[] | select(.type == "text") | .text
         else empty end'
```

Look for `"toolName": "read"` and `"isError": false`, followed by the version. Compare it with `grep '^jinja2==' terminal/requirements.txt`. A correct version alone does not confirm a tool call.

## Start an interactive session

Open a project directory and run `pi`. Use `/model` to choose another model. The running engine can reuse an unchanged prompt prefix. You can also [verify reuse after a model switch](/localllm/setup/pi-checkpoints/#verify-a-switch-in-pi).
