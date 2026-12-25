---
title: "Configuring the Strata server for Inkling 2 Mini"
short: Inkling 2 Mini server
description: "Serve the SQv2-20 weights with a shared vision reader and optional DFlash2 on one or two GPUs."
date: 2026-12-23 16:38:00 +0100
step: 18
stage: serving
permalink: /localllm/setup/server/inkling/
---

{% include chapter.html %}

[Inkling 2 Mini](/localllm/setup/inkling/) uses the SQv2-20 language weights and the shared Inkling vision file. The language weights alone exceed 16 GiB.

[One GPU](#one-gpu) · [Two GPUs](#two-gpus) · [Start](#start-the-server) · [Test](#verify-the-loaded-model) · [Performance tuning](#performance-tuning)

## Files and prerequisites

Both profiles select `drafting: dflash2` and request the drafter with `--draft dflash2`. Complete the [DFlash2 download](/localllm/setup/inkling/#dflash2-weights) and verify `dflash2.safetensors` beside the language model before selecting this mode. For ordinary decoding set both `"drafting": "off"` and the value after `"--draft"` to `"off"`. No drafter file is needed in that case.

The CUDA engine can report `dspark` in its capability output. That is a protocol label. Check the actual drafting mode after loading, particularly on a split where the available memory can change the decision.

The engine resolves its weight paths from `cwd`, the directory containing the executable. In `args`, `../../../../` leads back to the checkout root. The server resolves `tokenizer` from the directory where you launch Python.

## Choosing a layout

Start with two GPUs on the reference desktop. Check the [device order and available memory](/localllm/setup/server-basics/#gpu-placement-and-memory). The examples use GPU 0 for the 16 GiB card and GPU 1 for the 8 GiB card. Choose [one GPU](#one-gpu) or [two GPUs](#two-gpus). Run only one server on port 8095 at a time.

### Shared engine settings

The Inkling CUDA engine reads the language weights from `--native` and the image weights from `--vision`. `STRATA_INK_VISION_READER=cpu` leaves GPU memory available for the language model.

Both layouts set `--max-context 262144` and process up to 512 prompt tokens at a time (`--chunk 512`). The attention cache uses `--kv fp8`. With `--kv-offload auto`, the engine decides whether to use host memory for KV data where supported. The profiles set `conversation_cache_gb` to zero to disable the built-in disk cache.

Both profiles use the fork’s [`STRATA_INK_REPEAT_MIN_TOKENS=256` setting](/localllm/setup/server/tess/#repeated-values-in-code) so the engine can generate longer rows of repeated values in code.

### Context and sampling

The profiles select `high`, the [chat template’s default effort](https://huggingface.co/blog/inkling2mini).

[Thinking Machines’ generation settings](https://huggingface.co/thinkingmachines/Inkling-2-Mini/blob/main/generation_config.json) enable sampling and specify only one sampling value, **temperature 1.0**. Strata already supplies it. The [Inkling engine](https://github.com/dlaszlo/strata/blob/main/engine/src/inkling2/ink_serve.h) defaults to top-p 1.0, min-p 0.0 and top-k 64.

[Unsloth’s llama.cpp guide](https://unsloth.ai/docs/models/inkling-2-mini) also sets `--top-k 0` to disable the cutoff. Strata’s [profile parser](https://github.com/dlaszlo/strata/blob/main/terminal/serve/server_parts/http_api.py) accepts only 1 through 64. Sending `"top_k": 0` in an API request selects 64 candidates, so these profiles keep the engine default.

For coding agents, [Thinking Machines](https://huggingface.co/thinkingmachines/Inkling-2-Mini) recommends limiting both output tokens and agent turns. Inkling can repeatedly check its own work while debugging. Set `max_tokens` on each request and limit the number of turns in the agent client.

Save one of the following profiles in `vi`. Keep this terminal open for the [start command](#start-the-server).

## One GPU

Some expert weights stay in system memory. If the drafter does not fit, disable drafting as described [above](#files-and-prerequisites).

```bash
cd ~/strata
MODEL=models/inkling-2-mini
BASE="$MODEL/run.json"
PROFILE="$BASE"
vi "$PROFILE"
```

```json
{
  "model_name": "inkling-2-mini-sq-20",
  "arch": "inkling2_loop",
  "backend": "cuda",
  "cwd": "build-cuda/q4_lite/src/inkling2",
  "exe": "strata-inkling",
  "tokenizer": "models/inkling-2-mini/tokenizer",
  "gpu": [0],
  "gpu_order": "as_given",
  "parallel": 1,
  "fit_max_tokens": true,
  "reasoning_effort": "high",
  "quant": "SQ-20",
  "drafting": "dflash2",
  "conversation_cache_gb": 0,
  "args": [
    "--native", "../../../../models/inkling-2-mini/Inkling-2-Mini-SQv2-20.strata",
    "--max-context", "262144",
    "--kv", "fp8",
    "--kv-offload", "auto",
    "--chunk", "512",
    "--vision", "../../../../models/inkling-2-mini/Inkling-2-Mini-Vision-v2.strata",
    "--draft", "dflash2"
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

The two-card profile sets three more variables in `env` to control how the cards work together.

- `STRATA_INK_LS_GRAPH=1` lets each card replay a sequence of GPU operations for each new token. This reduces the number of commands the CPU has to issue.
- `STRATA_INK_LS_PACK=1` groups the data the next card needs into a single transfer.
- `STRATA_INK_LS_DRAFT=1` lets the first card run the drafter if it fits. Check the log for a fallback to ordinary decoding.

```bash
cd ~/strata
MODEL=models/inkling-2-mini
BASE="$MODEL/run-dual.json"
PROFILE="$BASE"
vi "$PROFILE"
```

```json
{
  "model_name": "inkling-2-mini-sq-20",
  "arch": "inkling2_loop",
  "backend": "cuda",
  "cwd": "build-cuda/q4_lite/src/inkling2",
  "exe": "strata-inkling",
  "tokenizer": "models/inkling-2-mini/tokenizer",
  "gpu": [1, 0],
  "gpu_order": "as_given",
  "parallel": 1,
  "fit_max_tokens": true,
  "reasoning_effort": "high",
  "quant": "SQ-20",
  "drafting": "dflash2",
  "conversation_cache_gb": 0,
  "args": [
    "--native", "../../../../models/inkling-2-mini/Inkling-2-Mini-SQv2-20.strata",
    "--max-context", "262144",
    "--kv", "fp8",
    "--kv-offload", "auto",
    "--chunk", "512",
    "--vision", "../../../../models/inkling-2-mini/Inkling-2-Mini-Vision-v2.strata",
    "--draft", "dflash2"
  ],
  "layer_split": "auto",
  "env": {
    "STRATA_INK_REWIND_CKPTS": "4",
    "STRATA_INK_REPEAT_MIN_TOKENS": "256",
    "STRATA_INK_LS_KV_GROW": "1",
    "STRATA_INK_LS_GRAPH": "1",
    "STRATA_INK_LS_PACK": "1",
    "STRATA_INK_LS_DRAFT": "1",
    "STRATA_INK_SPEC_SAMPLED": "1",
    "STRATA_INK_VISION_READER": "cpu"
  }
}
```

{% include server-start.md %}

{% include server-checks.md model="inkling-2-mini-sq-20" %}

## Performance tuning

**If you wait a long time for the first token, try fused attention.** During prompt processing, several attention heads read the same conversation history. The GPU can fetch a block of that history once and use it for three heads together. On a 248,969-token prompt, the wait fell by about 43%. The speed of the reply after that hardly changed.

### Time to first token

{% include tuned-copy.md %}

For either layout, add `"STRATA_INK_PF_FA": "1"` to the existing `env` object. Keep the vision and GPU settings in place. Compare the same long prompt after a fresh start for each setting. A cached prompt can hide the time spent reading it.

| Inkling 2 Mini | First token |
|---|---:|
| Original profile | 305.75–306.03 s |
| Fused attention | 174.95–175.02 s |

Each setting ran twice with greedy decoding. Generation after the long prompt stayed close to 33 tokens/s. **The answers changed.** Fused attention rounds intermediate values differently. The timing test did not assess quality. For a coding task, inspect the diff and run the same tests with each setting before keeping the change.

{% include test-tuned.md %}

### When DFlash2 stops drafting

**Check the log first.** If the drafter never loaded, follow the [file and memory checks](#files-and-prerequisites). For requests that use sampling, the two-card profile already enables verification of draft tokens. To enable it on one card, add `"STRATA_INK_SPEC_SAMPLED": "1"` to `env`.

If drafting starts and then stops as the conversation grows, look for `[InkDFlash2]` and `drafting off (plain steps)`. The engine estimates how much work it takes to check proposed tokens. It normally uses the location of the drafter’s lookup tables as a clue to where the conversation’s KV cache lives. The tables can be in system RAM while the cache is still on the GPU. In that case the estimate can make verification look too expensive.

Try one change at a time in `env` and repeat the same conversation.

1. **Check the cache location directly.** Set `"STRATA_INK_DF2_KV_COST": "1"`. The engine checks where the KV data is stored as the conversation grows. This leaves the lookup tables where they are. Look for `the K/V is on the card`, `partly in host memory` or `in host memory` in the `[InkDFlash2]` log.
2. **If the GPU has room**, remove the first setting and try `"STRATA_INK_DFLASH2_CODEBOOK": "gpu"`. This moves the lookup tables to the GPU and uses about 206 MiB of extra video memory.

On a SQL request that reused 53,606 of 53,607 input tokens, the first change raised generation from 59.06 to 91.14 tokens/s. The engine accepted 2,010 of 3,100 proposals. Moving the tables gave a similar result. For each of three seeds, the visible answers matched across settings and both runs. This test measures a follow-up with nearly the entire prompt cached.

{% include inkling-tuning.md folder="inkling-2-mini" %}

### Reuse across model switches

The `inkling` family supports [managed checkpoints](/localllm/setup/checkpoints/#managed-checkpoints) with one active request, including CUDA layer splits. The engine saves the prompt checkpoint and KV data and checks image digests for a prefix with pictures. The elastic one-million-token modes cannot use this feature.
