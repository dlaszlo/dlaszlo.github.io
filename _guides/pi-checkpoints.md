---
title: "Managing conversation state across model switches in Pi"
short: Pi checkpoints
description: "Use Pi’s built-in session ID to reuse prompt state across model switches. Check a restore and see which of four slots Strata replaces."
date: 2026-12-24 14:55:00 +0100
step: 28
stage: pi
permalink: /localllm/setup/pi-checkpoints/
---

{% include chapter.html %}

Pi stores the messages in a conversation. Strata can keep a [checkpoint](/localllm/setup/checkpoints/) of the work a model did while processing them. When you return to that model, a matching checkpoint can save time on long prompts.

**The automatic LRU cache described here is specific to the [dlaszlo/strata fork](https://github.com/dlaszlo/strata).** [Upstream Strata 0.2.41](https://github.com/Niko1221/Strata/blob/v0.2.41/terminal/serve/server.py#L10529-L10531) ignores the conversation key when choosing a slot.

The [Pi configuration](/localllm/setup/pi-models/#conversation-ids-and-checkpoints) enables the cache for all eight models. Pi 1.11.0 sends the conversation ID directly. No Pi extension or separate helper is required.

## How does Strata know which conversation is returning?

Each Pi conversation has a session ID. Changing the model with `/model` keeps that ID. Starting a conversation with `/new` creates a new one. Resuming a saved chat uses its original ID.

If you set up Pi before this feature was added, edit the existing `providers.strata` entry in `~/.pi/agent/models.json`. Merge these two settings into the existing objects. Keep the other fields, including the model list.

```json
{
  "headers": {"X-Strata-Checkpoints": "lru"},
  "compat": {"promptCacheKeyMode": "enabled"}
}
```

The header asks Strata to use its automatic cache. The compatibility setting adds the ID to the JSON body of `POST /v1/chat/completions`. Here is an example.

```json
{
  "model": "mistral-5-nano",
  "messages": [{"role": "user", "content": "Review this function."}],
  "prompt_cache_key": "01234567-89ab-7cde-8123-456789abcdef"
}
```

**llama-swap** uses `model` to choose a server and forwards the header and body. **Strata** looks up the conversation ID and assigns a private key called a lease. In the [manual switch test](/localllm/setup/switch-test/) you created the lease yourself. Here the server passes it to the engine as `session=` on the generation command.

Suppose Nano has read a long source file in slot 0. You switch to Qwen4 for a review, then back to Nano. The [private directory](/localllm/setup/checkpoints/#prepare-private-storage) lets each new Strata process find the same conversation.

| File | Purpose |
|---|---|
| `0.pi` | Connects a digest of Pi’s session ID to a lease and records the order of use. |
| `0.lease` | Holds the private key an engine checks before using slot 0. |
| `0.ncp` | Nano can save its prompt state here before unloading. |
| `0.qwen4.…state` | Qwen4 can save a separate checkpoint for the same conversation. |

Pi sends the full history each time. Nano checks the tokens and any images against its own checkpoint and processes the new material, including Qwen4’s review.

## Which conversation gets replaced?

LRU means **least recently used**. Strata fills empty slots first. Once all four are occupied, it looks at the order of requests. A conversation can be open in a terminal and still be the least recently used.

{% include pi-slot-locks.html %}

Replacing a slot removes the old conversation’s checkpoints across all models. Pi keeps the chat history. Returning to that chat may require processing the full prompt again.

**What gets locked?** Strata briefly locks the directory while choosing a slot so two simultaneous requests cannot claim the same free number. A second lock on the lease protects that slot while a request is in progress. Neither lock reserves a GPU. Manually assigned slots are excluded from replacement. If every slot is busy or manual, the request proceeds without a disk checkpoint.

**What stays on disk?** Closing Pi, using `/new` or stopping llama-swap leaves the cache in place. There is no expiry timer. Checkpoints can contain unencrypted text and image data. Even `--no-session` only disables Pi’s own chat history. Omit the two provider settings to opt out of future automatic saves. Existing files remain until replaced or cleared.

## Verify a switch in Pi

Start [llama-swap](/localllm/setup/llama-swap/#start-the-router) if it is stopped. For this test use the Nano and Qwen4 profiles from the manual switch test. Keep the same Pi session open for all three requests.

In a project directory, start an interactive session with a long enough first prompt for Nano to save a complete chunk. Bash repeats the word `data` 640 times. The test uses `--no-session` to keep the test chat out of Pi’s history. Strata can still retain the checkpoint.

```bash
pi --no-session --no-mcp --no-tools --model strata/mistral-5-nano \
  "$(printf ' data%.0s' {1..640}) Reply with the word ready."
```

1. Wait for Nano to finish. Use `/model` to select `strata/qwen4-35b-a3b-ud-q4_k_xl`.
2. Send **What word did I repeat?** The request triggers the switch. Wait for Qwen4 to finish.
3. In a second terminal, check the files while Qwen4 is still loaded.

```bash
cd ~/strata
find state/sessions/router -maxdepth 1 -type f \
  \( -name '*.lease' -o -name '*.pi' -o -name '*.ncp' -o -name '*.state' \) -printf '%f\n'
```

With an initially empty cache and a successful Nano save, expect `0.lease`, `0.pi` and `0.ncp`. The number can differ if another conversation owns slot 0. Keep both the lease and mapping contents private.

Back in Pi, use `/model` to select `strata/mistral-5-nano` and send **Repeat that word in uppercase.** After Nano answers, check its first request since reloading. Run this in the second terminal before sending another prompt.

```bash
backend=$(curl --noproxy '*' -fsS http://127.0.0.1:18080/running |
  jq -er '.running[] | select(.model == "mistral-5-nano") | .proxy')
curl --noproxy '*' -fsS "$backend/metrics" |
  jq '.requests[0] | {prompt_tokens, reused}'
```

A positive `reused` count on the first request after Nano restarts confirms that the engine recovered part of its prompt. A correct answer alone only shows that Pi sent the conversation history. A zero count means Nano processed the full prompt. Check the [conditions for a restore](/localllm/setup/checkpoints/#what-survives-a-restart) and confirm that the previous step produced a Nano checkpoint.

Exit Pi and repeat the `find` command. The lease and mapping should remain. A successful restore consumes the checkpoint file. The engine can write another one on the next switch.
