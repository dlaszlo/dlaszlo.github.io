---
title: "Saving and restoring model state with Strata"
short: Model checkpoints
description: "How Strata reuses prompt calculations after a model switch and which engines can restore text and image state."
date: 2026-12-23 16:42:00 +0100
step: 22
stage: serving
permalink: /localllm/setup/checkpoints/
---

{% include chapter.html %}

When a desktop can hold only one large model at a time, switching back to a previous model has two costs. The engine loads the weights, then processes the conversation again before it can generate the next token. A **checkpoint** can reduce the second cost.

## What survives a restart?

The client must keep and resend the messages, tool results and original images needed on the next turn. For example, [reloading Strata’s web chat](/localllm/setup/server-basics/#images-in-saved-strata-chats) can leave a preview without the original image. Strata renders that history with the model’s chat template and converts it into tokens. Processing those input tokens is called **prefill**.

When Pi appends a search result to a conversation, the running engine can reuse the unchanged beginning of the prompt. This **prefix** has to match token by token, including the same images in the same positions. Reuse in memory works without a conversation key.

Unloading the model clears that memory. To resume after a switch, the client needs a valid conversation key. Strata can then save a **checkpoint** on disk at a reusable position in the prefix. It contains attention keys and values (the **KV cache**) and any other state the engine needs to resume there.

## When does Strata save and restore state?

Read the sequence from top to bottom. The **User** column includes the client that sends the requests, such as Pi. **Nano** and **Qwen4** each represent a separate Strata server and its engine. The router waits for one server to exit before starting the other.

**Solid arrows** show the model switch. **Dashed arrows** show the disk operations when the client supplies a valid conversation key and the engine has a reusable prefix. The [first switching test](/localllm/setup/llama-swap/#switch-between-nano-and-qwen4) omits the key. The [restore test](/localllm/setup/switch-test/) uses the same router configuration and supplies the key.

{% include model-switch.html %}

Nano saves a reusable prefix during graceful shutdown. Qwen4 has its own state and works from the instructions and files the client sends it.

When Nano returns, it loads the weights first. Only after receiving the full request can it check the conversation key, model identity, tokens and any image data against its saved record. On a match, Nano restores the saved state and processes the remaining input, including the patch. If the record is missing or the prefix has changed, Nano processes the full prompt. Editing a tool definition near the start of the conversation can cause such a miss.

### A measured example

In a two-GPU Nano test with 256-token prefill chunks and temperature zero, the last complete chunk ended at token 9,216. The engine saved that boundary on shutdown.

| Nano prompt | First start | After restart |
|---|---:|---:|
| Input tokens | 9,250 | 9,250 |
| Tokens restored | 0 | 9,216 |
| Tokens requiring prefill | 9,250 | 34 |
| Prefill time | 71.52 s | 0.39 s |

All 96 generated tokens matched in this test. The timings exclude loading the model. The engine also spends time writing the checkpoint at shutdown. For a short conversation, rereading the prompt may be faster than saving and restoring it.

## Which checkpoint mechanism applies?

Start with the executable in the profile’s `exe` field. Strata ships several engines with different cache options.

- The upstream `strata` engine supports [prompt and conversation caching](https://github.com/Niko1221/Strata/blob/main/docs/DETAILS.md). `--prompt-cache` controls the number of prompt checkpoints and `--prompt-cache-every` sets the spacing in tokens. `--conversation-cache-mib` and `--conversation-cache-slots` limit the RAM and number of parked conversations. On supported builds, `--conversation-spill-persist` keeps the SSD tier across restarts. `--conversation-spill-idle-s` controls when idle conversations can be written to it.
- The fork’s [native CUDA engine](https://github.com/dlaszlo/strata/blob/main/docs/NEMOCHONK_NATIVE_STATE.md) `strata-nemochonk` can save one conversation with `--park FILE`. The upstream native Nano executable in Strata 0.2.41 rejected `--conversation-spill-persist` in a direct test.
- For several independent conversations, the fork provides [managed checkpoints](#managed-checkpoints). The standard one- and two-GPU profiles work without a checkpoint manager. Managed checkpoints require a compatible launcher and client.

## Managed checkpoints

### Four conversation slots

The fork supports **four slots per run directory**, numbered `0` through `3`. Each slot identifies one conversation whose checkpoints the engines can save and restore. The limit applies to how many independent histories can retain state across switches. The router still runs one model at a time in this setup.

Here is one possible assignment. Any role can use any slot.

| Slot | Example conversation | Lease file |
|---|---|---|
| 0 | Nano coordinates the task | `0.lease` |
| 1 | Qwen4 implements the change | `1.lease` |
| 2 | Nano reviews the patch in a fresh conversation | `2.lease` |
| 3 | A second Qwen4 agent investigates a failing test | `3.lease` |

If the coordinator reviews the patch in its original conversation, it returns to slot 0. An independent reviewer needs its own slot even when both agents use Nano. If one conversation switches models, it keeps its slot and each model stores its own checkpoint.

When a fifth conversation needs a slot, the automatic cache replaces the least recently used entry that has no request in progress. Manually reserved slots are protected. If all four are protected or busy, the request proceeds without a disk checkpoint.

### Model support

All eight models can restore text checkpoints in the fork’s single-request CUDA profiles. Seven also support prompts with pictures. The client must resend the original pictures with their messages. The engine checks that the pictures belong to the same part of the prompt before it reuses the saved state.

| Model | Launcher setting | Image matching |
|---|---|---|
| [Ornith](/localllm/setup/server/) | `ornith` | Projected rows and positions |
| [Qwen4](/localllm/setup/server/qwen4/) | `qwen4` or `qwen4one` | Grid, projected rows and positions |
| [Nano](/localllm/setup/server/nano/) | `nano` | Projected rows and layout |
| [Tess](/localllm/setup/server/tess/) | `tess` | Picture digests and positions |
| [Inkling](/localllm/setup/server/inkling/) | `inkling` | Picture digests and positions |
| [Comet](/localllm/setup/server/comet/) | `comet` | Text only |
| [Hy4](/localllm/setup/server/hy4/) | `hy4` | Resized pixels, dimensions and positions |
| [Muse Glimmer](/localllm/setup/server/muse/) | `muse` | Image file contents and surrounding tokens |

The launcher sets `STRATA_SESSION_ENGINE` to the family name in the middle column and passes the private checkpoint directory in `STRATA_SESSION_DIR`. The model profiles stay independent of the router.

In a Nano test through llama-swap, the returning engine reused 523 of 539 input tokens on a request containing an image. It read the same number from the picture both times. The count includes the text and the image.

### Who manages the slots?

For [Pi conversations](/localllm/setup/pi-checkpoints/), Pi sends its session ID. Automatic LRU management of these four slots across model switches and Pi restarts requires the [dlaszlo/strata fork](https://github.com/dlaszlo/strata). In the [manual test](/localllm/setup/switch-test/) you manage one reservation yourself.

A private identifier called a *lease* belongs to each occupied slot. Reassigning a slot generates a fresh lease so the old key can no longer select it.

The outgoing engine needs time to save its state and exit before the next engine starts. A successful restore consumes the saved record. If the engine stops before saving again, it may need to process the full history on its next start.

Checkpoints can contain unencrypted text and image data. Automatic entries stay on disk until replaced or cleared. In the manual test you revoke the lease and remove the checkpoints yourself. Stopping llama-swap can write a final checkpoint, so stopping the router alone does not clear a conversation.

### Disk and RAM requirements

The [managed session protocol](https://github.com/dlaszlo/strata/blob/main/docs/MANAGED_SESSIONS.md) limits checkpoints to 7.5 GiB across all slots and sets aside another 512 MiB for transient files, image projections and metadata. The writer also leaves 4 GiB free on disk. A save that exceeds the budget is skipped.

A checkpoint can fit on disk and still require too much RAM to restore. The [Inkling engine](https://github.com/dlaszlo/strata/blob/main/engine/src/inkling2/ink_serve.h) allows for two copies of the payload and requires 8 GiB to remain available. For a 2 GiB payload, Inkling and Tess therefore need about 12 GiB of available host memory at restore time. If the check fails, the engine processes the prompt again.

## Prepare private storage

All eight engines share a private directory under the Strata checkout. Use a local filesystem with Linux `O_TMPFILE` support. This lets the engine write a checkpoint without giving it a visible filename until the write succeeds. Exclude the directory from backups.

```bash
cd ~/strata
mkdir -p -m 700 state/sessions state/sessions/router
git check-ignore -q state/sessions/example || printf '\n/state/sessions/\n' >> .git/info/exclude
stat -c '%a %n' state/sessions state/sessions/router
```

Both directories should show `700`, which limits access to the owner. If either existing directory has wider permissions, run `chmod 700 state/sessions state/sessions/router` before starting the router. Use this directory with only one router at a time.

The [next chapter](/localllm/setup/llama-swap/#route-requests-to-nano) sets both environment variables in the router configuration. Ordinary requests can run without a lease. The [restore test](/localllm/setup/switch-test/) reserves a slot for one conversation.
