---
title: "Live engine metrics and subagent activity in Pi"
short: Engine and subagent activity
description: "Show token rates and GPU usage in the footer and follow each subagent’s messages and tool calls in the chat."
date: 2026-12-24 15:05:00 +0100
step: 29
stage: pi
permalink: /localllm/setup/pi-status/
---

{% include chapter.html %}

This optional extension replaces Pi’s usual footer with two lines when you select a local Strata model. The first line shows the request status. The second shows context usage and hardware activity, including between requests. If you also install [pi-subagents](/localllm/setup/pi-subagents/), the same file displays the active child’s work in the conversation.

```text
Reading · 8704/11552 · 6400 cached · 82.6 tok/s            Mistral 5 Nano · high
2.4%/262k (auto)     CPU 57% · GPU0 4% 14.8/16 GiB · GPU1 6% 6.8/8 GiB
```

The GPU memory figures show how much memory is occupied. The percentages show recent activity. With [Nano’s two-GPU settings](/localllm/setup/server/nano/#when-reading-the-prompt-is-slow), the GPU can process weights transferred from system RAM during prompt reading. When generating one token at a time, Nano still uses the CPU for experts outside GPU memory.

After the reply, the first line summarizes the last request. The hardware readings continue to update below it.

```text
33.6 tok/s · 317 tokens · 256 cached · first token 2.33 s
```

Here `317 tokens` counts generated tokens, including reasoning. The engine reused 256 input tokens from the cache. The displayed 33.6 tokens/s is the average generation rate for this request. A Pi task that calls tools can issue several model requests.

## Install the extension

This setup uses Pi 1.11.0 with the [local Strata provider](/localllm/setup/pi-models/). Run Pi on the same machine as llama-swap and Strata. The extension reads the router address from the selected model and accepts only HTTP on `127.0.0.1` or `localhost`.

Create one file in your user account. Pi loads it in every project.

```bash
mkdir -p ~/.pi/agent/extensions
vi ~/.pi/agent/extensions/strata-status.js
```

Copy the complete file below. Node and Pi provide the imports. The footer works on its own. Pi loads the child display automatically when it finds the subagent package installed in the next chapter.

```javascript
{% include strata-status.js %}
```

Save the file and run `/reload` in Pi, or start a new `pi` session.

## Check the display

Select a Strata model with `/model`. If it is already loaded, expect **Ready** and the GPU readings. **Not loaded** means there is no running server for that selection. Send a prompt that takes a few seconds to answer.

```text
Write TEST_OK, then list the integers from 1 to 45 in increasing order.
```

- **Waiting for llama-swap** means the selected model has no entry in the router’s `/running` list yet. **Starting · waiting for Strata · 12 s** means the router has started the backend and is waiting for it to become ready. The timer starts with the Pi task. GPU readings appear once Strata serves `/metrics` and the router reports `ready`.
- **Reading** shows prompt progress. An ellipsis means the engine has yet to report a position. The rate here measures newly processed input tokens. The cached count shows how many tokens the engine reused.
- **Thinking** and **Generating** show output speed, generated tokens and elapsed request time. The count includes reasoning tokens. A short phase can finish between updates.
- **CPU** shows total system CPU usage. **GPU** shows utilization and used versus total VRAM for each card. These figures cover all processes on the card. They cannot tell you which layers a model placed there.
- **First token** measures the time from entering Strata’s engine queue to the first token, including prompt processing. Loading a model through llama-swap can add time before that measurement starts.

## How it works

When Pi starts or you select a model, `snapshot` looks up the selected model in llama-swap’s `/running` response. Once the model is ready, the extension reads `/metrics` from its current proxy address. This works even when the backend port changes. Neither request loads a model. The extension sends no credentials and follows no redirects.

`progress` formats the engine phase and `card` formats each GPU. The extension uses `setFooter` to replace the working directory and cumulative counters with the live readings. Pi supplies the model name, reasoning level and context usage. The `(auto)` indicator means automatic context compaction is enabled. `row` fits the values to the terminal width.

The next update runs one second after the previous check during a turn and five seconds later when idle. If the service is unreachable, the panel reports that metrics are unavailable and retries.

When Pi finishes, `agent_settled` switches to the idle interval and requests a summary. The extension ignores records that started before the current run. Strata reports server-wide metrics, so another client using the same model at the same time can affect the display.

Switching to another provider restores Pi’s normal footer. The extension adds no messages to the conversation and has no role in [checkpoint management](/localllm/setup/pi-checkpoints/).

## How the child display works

With `pi-subagents@0.90.0`, a local foreground child runs in the same Node process as its parent. The extension registers this same file for the child using `registerRequiredChildExtensions`. The two instances exchange display events over a Node channel in memory.

1. The parent receives the role and run ID when the child starts. It adds a display entry to the chat using `pi.appendEntry`. Only the run ID goes into that entry. Pi excludes it from the model prompt.
2. The child reads the run ID from its session path, `<run ID>/run-0/session.jsonl`. It forwards text, thinking, tool activity and the end of shell output as Pi receives them. The parent checks the ID before displaying each event.
3. The footer follows the child’s model until it finishes. While a command runs, its name and elapsed time take priority over the engine’s idle status. The second line labels the coordinator’s context usage **Parent**.
4. The parent keeps the display text in memory for the eight most recent runs, up to 256 blocks or about 65,536 characters per run. Reloading Pi clears this view. The subagent package manages its own transcript separately.

The [next chapter](/localllm/setup/pi-subagents/#follow-a-run) explains how to follow a run and use the keyboard controls.
