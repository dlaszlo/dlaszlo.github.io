---
title: "Configuring the Strata server for Comet 60B"
short: Comet 60B server
description: "Serve the text-only Q4_K_M model and configure the expert cache on one or two GPUs."
date: 2026-12-23 16:39:00 +0100
step: 19
stage: serving
permalink: /localllm/setup/server/comet/
---

{% include chapter.html %}

[Comet 60B](/localllm/setup/comet/) uses one Q4_K_M file. The dedicated engine reads its weights and the server reads its embedded tokenizer and chat template. This configuration accepts text only.

[One GPU](#one-gpu) · [Two GPUs](#two-gpus) · [Start](#start-the-server) · [Test](#verify-the-loaded-model) · [Performance tuning](#performance-tuning)

## Files and prerequisites

The GGUF supplied to `--model` includes the prediction weights for `--mtp`. The expert cache requires no separately trained routing profile.

## Choosing a layout

Start with two cards on the reference desktop. The 40 GiB file is larger than the combined GPU memory. The expert caches keep frequently used weights on the cards, and the engine accesses the rest through the host. An SSD helps when the data is absent from RAM.

Check the [device order and available memory](/localllm/setup/server-basics/#gpu-placement-and-memory). The examples use GPU 0 for the 16 GiB card and GPU 1 for the 8 GiB card. Choose [one GPU](#one-gpu) or [two GPUs](#two-gpus). Run only one server on port 8095 at a time.

### Shared engine settings

| Option | Role in these profiles |
|---|---|
| `--tile 8`, `--batch-verify 1` | Process up to eight tokens at once for short prompts. Check several draft proposals together during generation. |
| `--mtp 5` | Allow up to five draft tokens per round. |
| `--prefill 2048`, `--layer-span 131072` | Read a long prompt in chunks of up to 2,048 tokens. Process up to 131,072 tokens at one layer before moving to the next so several chunks can use the same weights. |
| `--tc-dense`, `--tc-moe`, `--tc-attn` | Use the GPU’s specialized matrix units (Tensor Cores) for the shared layers, experts and attention while reading the prompt. |
| `--ssd 1` | Here SSD means [state space duality](https://github.com/dlaszlo/strata/blob/main/engine/src/comet/prompt_ssd.cuh). It lets the Mamba-2 layers process groups of prompt tokens in parallel. This setting has no effect on disk use. |
| `--warm-map 1` | Read parts of the GGUF into system RAM ahead of time when enough memory is available. |
| `--cache-mib`, `--peer-mib` | Budget expert weights on the primary and peer GPUs in MiB. A zero peer budget selects the single-card layout. |
| `--kv-lend 1` | Lend unused KV memory to expert storage and reclaim it as the conversation grows. |
| `--retune 64` | Use the prompt to decide which experts to keep on the GPU. Replace up to 64 per model block. |
| `OMP_NUM_THREADS`, `STRATA_COMET_SPARSE_MIB` | Set the number of CPU workers and the memory budget in MiB for [reusing expert weights on the CPU](#when-the-cpu-keeps-reading-the-same-weights). |
| `--hold 1` | Allow the server to pause generation at a reasoning budget and continue the response. |
| `comet_history` | Preserve the token boundaries of previous replies when the client sends the conversation back. |

### Context and sampling

Both profiles set `--ctx 262144`. [Multiverse Computing](https://huggingface.co/MultiverseComputingCAI/Comet_60B_A12B_BF16) recommends **temperature 1.0 and top-p 0.95** for reasoning, tool calls and chat. The [Comet engine](https://github.com/dlaszlo/strata/blob/main/engine/src/comet/serve.hpp) defaults to greedy decoding, so both profiles set these two values explicitly. The engine leaves top-k unrestricted and min-p at 0.

Save one of the following profiles in `vi`. Keep this terminal open for the [start command](#start-the-server).

## One GPU

The primary expert cache has a 6,848 MiB budget and the peer budget is zero. Reduce `--cache-mib` if other applications share the card. Leave room for weights, attention state and working buffers.

```bash
cd ~/strata
MODEL=models/comet-60b-a12b
BASE="$MODEL/run.json"
PROFILE="$BASE"
vi "$PROFILE"
```

```json
{
  "model_name": "comet-60b-a12b",
  "arch": "comet",
  "backend": "cuda",
  "cwd": ".",
  "exe": "build-cuda/q4_lite/strata-comet",
  "gpu": [0],
  "gpu_order": "as_given",
  "parallel": 1,
  "fit_max_tokens": true,
  "sampling": {
    "temperature": 1.0,
    "top_p": 0.95
  },
  "comet_history": true,
  "args": [
    "--model", "models/comet-60b-a12b/Comet-60B-A12B-Q4_K_M.gguf",
    "--ctx", "262144",
    "--tile", "8",
    "--mtp", "5",
    "--prefill", "2048",
    "--batch-verify", "1",
    "--warm-map", "1",
    "--retune", "64",
    "--cache-mib", "6848",
    "--peer-mib", "0",
    "--kv-lend", "1",
    "--tc-dense", "1",
    "--tc-moe", "1",
    "--tc-attn", "1",
    "--ssd", "1",
    "--layer-span", "131072",
    "--hold", "1"
  ],
  "env": {
    "OMP_NUM_THREADS": "6",
    "STRATA_COMET_SPARSE_MIB": "4608"
  }
}
```

After saving `run.json`, [start the server](#start-the-server).

## Two GPUs

The second card contributes up to 7,424 MiB for experts. This is a tight budget for an 8 GiB card driving a display. Lower `--peer-mib` if necessary. The engine expects the primary card first.

```bash
cd ~/strata
MODEL=models/comet-60b-a12b
BASE="$MODEL/run-dual.json"
PROFILE="$BASE"
vi "$PROFILE"
```

```json
{
  "model_name": "comet-60b-a12b",
  "arch": "comet",
  "backend": "cuda",
  "cwd": ".",
  "exe": "build-cuda/q4_lite/strata-comet",
  "gpu": [0, 1],
  "gpu_order": "as_given",
  "parallel": 1,
  "fit_max_tokens": true,
  "sampling": {
    "temperature": 1.0,
    "top_p": 0.95
  },
  "comet_history": true,
  "args": [
    "--model", "models/comet-60b-a12b/Comet-60B-A12B-Q4_K_M.gguf",
    "--ctx", "262144",
    "--tile", "8",
    "--mtp", "5",
    "--prefill", "2048",
    "--batch-verify", "1",
    "--warm-map", "1",
    "--retune", "64",
    "--cache-mib", "6848",
    "--peer-mib", "7424",
    "--kv-lend", "1",
    "--tc-dense", "1",
    "--tc-moe", "1",
    "--tc-attn", "1",
    "--ssd", "1",
    "--layer-span", "131072",
    "--hold", "1"
  ],
  "env": {
    "OMP_NUM_THREADS": "6",
    "STRATA_COMET_SPARSE_MIB": "4608"
  }
}
```

{% include server-start.md %}

{% include server-checks.md model="comet-60b-a12b" text_only=true %}

## Performance tuning

**Start with expert placement if you run similar tasks repeatedly.** A GPU can hold only part of Comet’s weights. A *routing trace* records which experts the model selects. Comet counts those selections and uses the result to decide which weights to keep on each card. A trace from code edits may help with the next edit and do little for a different workload. Keep one task out of the recording for comparison.

### Record a routing trace

Choose a fresh output name. Comet truncates an existing trace when it opens the file. Keep the trace private.

{% include recording-copy.md %}

1. Replace `"--layer-span", "131072"` with `"--routes", "models/comet-60b-a12b/coding.routes"` in `args`. The engine rejects tracing with layer spans enabled.
2. [Start the server](#start-the-server), send several [representative text requests](/localllm/setup/server-basics/#expert-profiles) and stop it cleanly.
3. Check that the trace has at least one row and zero malformed rows. Each row contains a layer number and 22 expert IDs.

```bash
awk 'NF != 23 { bad++ } END { print NR, "rows,", bad+0, "malformed"; exit (!NR || bad) }' "$MODEL/coding.routes"
```

### Use the trace for placement

{% include tuned-copy.md %}

Keep `--layer-span` and add `"--profile", "models/comet-60b-a12b/coding.routes"` to `args`. Leave `--routes` out so the trace survives the next start.

{% include test-tuned.md %}

### When generation is slow

Comet’s MTP head proposes several tokens at once. The main model checks them together. If two proposed tokens need the same expert, the engine can sometimes read its weights once for both. Start by testing the option that matches where the work runs.

Add one option and its value to `args` in the tuned copy, for example `"--paired-up", "1"`. Keep the expert ranking, cache sizes and prompt fixed. Compare generation speed and check that the edit still passes its tests.

| Option | When it can help |
|---|---|
| `--paired-up 1` | When the CPU handles the same expert for two tokens, it can reuse the Q4_K weights for the first part of the calculation. |
| `--expert-batch 1` | When several proposals use experts already on a GPU, the card can process that work in groups. |
| `--draft-argmax 1` | When the drafter picks its highest-scoring token, the GPU sends back just the winning ID. This saves a transfer of the scores for the entire vocabulary. |
| `--mtp-replay 1` | If only part of a proposal is accepted, rebuild the model state for the accepted part. This requires `--batch-verify 1` and `--mtp` between 2 and 8. The example uses 5. |
| `--share-expert-work 1` | When GPU memory is tight, let prompt operations that run at different times share temporary storage. Check peak memory use. |

On a two-card code edit with 2,048 output tokens, the original settings gave **38.06–38.13 tokens/s**. With `--paired-up 1` alone the result was 38.68–38.71, and with `--expert-batch 1` alone it was 38.61–38.73. Sharing temporary storage alone left the rate unchanged.

A trial with all five options reached **39.69–39.81 tokens/s** with matching output. That trial also increased `--cache-mib` from 6848 to 7392 and reduced `--peer-mib` from 7424 to 7040. The short task showed no clear improvement. To reproduce the comparison, test the changed cache sizes on their own before enabling the five options together.

### When the CPU keeps reading the same weights

Comet can skip some work when groups of input values are zero. To do that efficiently, it rearranges the weights for the part of an expert that reduces its output back to the model’s width. This takes time and system RAM. The profiles allow up to 4,608 MiB for these rearranged weights through `STRATA_COMET_SPARSE_MIB`.

Keep that cache enabled for the following experiments. Add one variable at a time to `env` and compare repeated requests as well as the first one.

- If drafting frequently needs the same weights, `STRATA_COMET_SPARSE_DRAFT=1` lets MTP use the cached copies.
- If experts move to the GPU during a session, `STRATA_COMET_SPARSE_RECYCLE=1` makes their former CPU cache slots available for other experts.
- For Q5 weights, `STRATA_COMET_SPARSE_Q5_HITS` sets how often a weight must be used before Comet rearranges it. Zero leaves Q5 packing off. A low threshold can fill the cache with weights used only briefly.

### When a conversation changes direction

If the model starts using different experts during a long reply, `--adapt N` in `args` lets Comet replace up to `N` experts per layer during generation. Values range from 1 to 32. Zero disables replacement. Moving weights costs time, so check the total time for the reply.

If the model accepts few draft tokens, try `--mtp-auto 1` with `--mtp` set to 2–5. This lets Comet vary how many tokens it proposes. Simply increasing the maximum slowed both tasks in the comparison.

For diagnostics, `--time-prefill 1` reports time spent reading the prompt and `--time-decode 1` breaks down generation time. To check how often the CPU could skip groups of zero values, set `STRATA_COMET_COUNT_COLUMNS=1` in `env`. This last option counts opportunities for savings.

### Reuse across model switches

Keep `--reuse 1` (the default) for [managed checkpoints](/localllm/setup/checkpoints/#managed-checkpoints) with the `comet` family key. The engine stores a text prefix and its final prediction scores. It usually reads the last eight tokens again because the chat template can change the end of the prompt on the next turn.
