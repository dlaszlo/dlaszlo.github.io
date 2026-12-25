---
title: "Configuring the Strata server for Tess 4.5"
short: Tess 4.5 server
description: "Serve Tess NVFP4 on one GPU or split its layers across two. Reuse the Inkling vision weights."
date: 2026-12-23 16:37:00 +0100
step: 17
stage: serving
permalink: /localllm/setup/server/tess/
---

{% include chapter.html %}

[Tess 4.5](/localllm/setup/tess/) runs on the Inkling engine with NVFP4 language weights and the tokenizer exported from its GGUF.

[One GPU](#one-gpu) · [Two GPUs](#two-gpus) · [Start](#start-the-server) · [Test](#verify-the-loaded-model) · [Performance tuning](#performance-tuning)

## Files and prerequisites

Tess uses `models/inkling-2-mini/Inkling-2-Mini-Vision-v2.strata` for pictures. This is the only file needed from Inkling.

The engine resolves its weight paths from `cwd`, the directory containing the executable. In `args`, `../../../../` leads back to the checkout root. The server resolves `tokenizer` from the directory where you launch Python.

## Choosing a layout

Start with one GPU on the reference desktop. Check the [device order and available memory](/localllm/setup/server-basics/#gpu-placement-and-memory). The examples use GPU 0 for the 16 GiB card and GPU 1 for the 8 GiB card. Choose [one GPU](#one-gpu) or [two GPUs](#two-gpus). Run only one server on port 8095 at a time.

### Shared engine settings

The Inkling CUDA engine reads the language weights from `--native` and the image weights from `--vision`. `STRATA_INK_VISION_READER=cpu` leaves GPU memory available for the language model.

Both layouts set `--max-context 262144` and process up to 512 prompt tokens at a time (`--chunk 512`). The attention cache uses `--kv fp8`. With `--kv-offload auto`, the engine decides whether to use host memory for KV data where supported. The profiles set `conversation_cache_gb` to zero to disable the built-in disk cache.

### Repeated values in code

The Inkling engine can mistake repeated values in a data table for a loop and stop generating before the table is complete.

Both profiles use the fork’s `STRATA_INK_REPEAT_MIN_TOKENS=256` setting. For a pattern of two or more tokens, the repetition must span at least 256 tokens before the engine can stop the reply. The limit for a single repeated token stays unchanged.

### Context and sampling

Both profiles disable speculative decoding with `"drafting": "off"` and `--draft off`.

[The Tess model card](https://huggingface.co/migtissera/Tess-4.5-26B-A3B) recommends `xhigh` effort or `high` for lower latency. These profiles use `high`. The publisher used temperature 1.0 and top-p 0.95 in its evaluations. Strata already supplies that temperature. The profiles set only `top_p` to 0.95 to match the evaluation setting, keeping the Inkling engine’s top-k of 64.

Save one of the following profiles in `vi`. Keep this terminal open for the [start command](#start-the-server).

## One GPU

The engine places as many experts as it can on the main card. Check memory use on a long request before assuming that every expert fits.

```bash
cd ~/strata
MODEL=models/tess-4.5-26b-a3b
BASE="$MODEL/run.json"
PROFILE="$BASE"
vi "$PROFILE"
```

```json
{
  "model_name": "tess-4.5-26b-a3b",
  "arch": "inkling2_loop",
  "backend": "cuda",
  "cwd": "build-cuda/q4_lite/src/inkling2",
  "exe": "strata-inkling",
  "tokenizer": "models/tess-4.5-26b-a3b/tokenizer",
  "gpu": [0],
  "gpu_order": "as_given",
  "parallel": 1,
  "fit_max_tokens": true,
  "reasoning_effort": "high",
  "sampling": {
    "top_p": 0.95
  },
  "quant": "NVFP4",
  "drafting": "off",
  "conversation_cache_gb": 0,
  "args": [
    "--native", "../../../../models/tess-4.5-26b-a3b/Tess-4.5-Inkling-2-Mini-NVFP4.gguf",
    "--max-context", "262144",
    "--draft", "off",
    "--kv", "fp8",
    "--kv-offload", "auto",
    "--chunk", "512",
    "--vision", "../../../../models/inkling-2-mini/Inkling-2-Mini-Vision-v2.strata"
  ],
  "env": {
    "STRATA_INK_REWIND_CKPTS": "4",
    "STRATA_INK_REPEAT_MIN_TOKENS": "256",
    "STRATA_INK_VISION_READER": "cpu"
  }
}
```

After saving `run.json`, [start the server](#start-the-server).

## Two GPUs

The two-GPU profile lists the smaller card first in `"gpu": [1, 0]`. Strata passes `--gpus 1,0` within that visible device list, so the engine uses the larger card as its primary.

With `"layer_split": "auto"`, Strata passes `--layer-split auto` to the CUDA engine. It divides the layers according to available memory. A manual value such as `"18,6"` requests 18 layers on the first stage and six on the second. If the second card cannot hold all the experts for its share, the engine moves layers back to the first. Check the startup log for `layer split: cut back` to see the actual counts. Count the 24 physical layers once, even though the model makes 48 visits. `STRATA_INK_LS_KV_GROW=1` lets the KV cache grow as longer prompts arrive.

```bash
cd ~/strata
MODEL=models/tess-4.5-26b-a3b
BASE="$MODEL/run-dual.json"
PROFILE="$BASE"
vi "$PROFILE"
```

```json
{
  "model_name": "tess-4.5-26b-a3b",
  "arch": "inkling2_loop",
  "backend": "cuda",
  "cwd": "build-cuda/q4_lite/src/inkling2",
  "exe": "strata-inkling",
  "tokenizer": "models/tess-4.5-26b-a3b/tokenizer",
  "gpu": [1, 0],
  "gpu_order": "as_given",
  "parallel": 1,
  "fit_max_tokens": true,
  "reasoning_effort": "high",
  "sampling": {
    "top_p": 0.95
  },
  "quant": "NVFP4",
  "drafting": "off",
  "conversation_cache_gb": 0,
  "args": [
    "--native", "../../../../models/tess-4.5-26b-a3b/Tess-4.5-Inkling-2-Mini-NVFP4.gguf",
    "--max-context", "262144",
    "--draft", "off",
    "--kv", "fp8",
    "--kv-offload", "auto",
    "--chunk", "512",
    "--vision", "../../../../models/inkling-2-mini/Inkling-2-Mini-Vision-v2.strata"
  ],
  "layer_split": "auto",
  "env": {
    "STRATA_INK_REWIND_CKPTS": "4",
    "STRATA_INK_REPEAT_MIN_TOKENS": "256",
    "STRATA_INK_LS_KV_GROW": "1",
    "STRATA_INK_VISION_READER": "cpu"
  }
}
```

{% include server-start.md %}

{% include server-checks.md model="tess-4.5-26b-a3b" %}

## Performance tuning

**If you wait a long time for the first token, try fused attention.** During prompt processing, several attention heads read the same conversation history. The GPU can fetch a block of that history once and use it for three heads together. On a 248,969-token prompt, the wait fell by about 31%. The speed of the reply after that hardly changed.

### Time to first token

{% include tuned-copy.md %}

For either layout, add `"STRATA_INK_PF_FA": "1"` to the existing `env` object. Keep the vision and GPU settings in place. Compare the same long prompt after a fresh start for each setting. A cached prompt can hide the time spent reading it.

| Tess 4.5 | First token |
|---|---:|
| Original profile | 349.52–349.53 s |
| Fused attention | 242.73–242.75 s |

Each setting ran twice with greedy decoding. Generation after the long prompt stayed close to 35 tokens/s. **The answers changed.** Fused attention rounds intermediate values differently. The timing test did not assess quality. For a coding task, inspect the diff and run the same tests with each setting before keeping the change.

{% include test-tuned.md %}

### CPU or GPU expert computation

Keep `--draft off` for Tess. Inkling’s DFlash2 files belong to a different set of model weights.

If some experts stay in system RAM, the engine can either compute their results on the CPU or transfer their weights to the GPU. The GPU needs time to receive those weights, so a faster card alone does not determine which option wins. **Leave `STRATA_INK_EXACT` unset for normal use.** The engine times both options at startup when the weights are in RAM reserved for GPU transfers.

To check the automatic choice, keep the attention setting fixed and compare two runs. Set `"STRATA_INK_EXACT": "1"` in `env` for GPU computation, then change it to `"0"` for CPU computation. Check the `[InkHybrid] cold experts` line at startup and measure generation speed. The Tess checkpoint tests used `"1"` to keep this choice fixed.

{% include inkling-tuning.md folder="tess-4.5-26b-a3b" %}

### Reuse across model switches

The `tess` family supports [managed checkpoints](/localllm/setup/checkpoints/#managed-checkpoints) with one active request, including CUDA layer splits. The engine saves the prompt checkpoint and KV data and checks image digests for a prefix with pictures. The elastic one-million-token modes cannot use this feature.
