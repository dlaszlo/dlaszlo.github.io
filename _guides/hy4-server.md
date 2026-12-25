---
title: "Configuring the Strata server for Hy4-Flash"
short: Hy4-Flash server
description: "Set the host expert and Engram budgets for one or two GPUs and enable the vision shard."
date: 2026-12-23 16:40:00 +0100
step: 20
stage: serving
permalink: /localllm/setup/server/hy4/
---

{% include chapter.html %}

[Hy4-Flash](/localllm/setup/hy4/) streams weights from storage during inference. Both profiles assume 64 GiB of RAM and fast local storage.

[One GPU](#one-gpu) · [Two GPUs](#two-gpus) · [Start](#start-the-server) · [Test](#verify-the-loaded-model) · [Performance tuning](#performance-tuning)

## Files and prerequisites

The file passed to `--native` supplies the routed experts and the prediction weights selected by `--draft dfly2`. The engine reads the lookup table from `--engram` and the image weights from `--vision`. The exported tokenizer stays in the Hy4 model directory.

The example uses `build-cuda/flash_next/strata-hy4`. If you built only the copy under `q4_lite`, replace `flash_next` with `q4_lite` in `cwd`. The two directories are at the same depth.

The engine resolves its weight paths from `cwd`, the directory containing the executable. In `args`, `../../` leads back to the checkout root. The server resolves `tokenizer` from the directory where you launch Python.

## Choosing a layout

Use two cards when available. Both layouts divide system RAM among three uses.

- `--ram-experts-gb 36` keeps up to 36 GiB of expert weights in memory.
- `--engram-cache-mib 512` allows 512 MiB for frequently used entries in the Engram lookup table.
- `STRATA_CPUEXP_COLD_CACHE_MB=1280` allows another 1,280 MiB to hold recently used expert weights read from storage.

The operating system and temporary buffers also need RAM. Check `free -h` before starting. If other applications need more space, reduce the expert budget and expect more reads from storage.

Check the [device order and available memory](/localllm/setup/server-basics/#gpu-placement-and-memory). The examples use GPU 0 for the 16 GiB card and GPU 1 for the 8 GiB card. Choose [one GPU](#one-gpu) or [two GPUs](#two-gpus). Run only one server on port 8095 at a time.

### Context and sampling

Both profiles set `--max-context 262144`, use an 8-bit attention cache (`--kv q8`) and select high reasoning effort. Strata applies [Tencent’s recommended temperature of 0.9 and top-p of 1.0](https://huggingface.co/tencent/Hy4-flash). The engine defaults to top-k 64.

Save one of the following profiles in `vi`. Keep this terminal open for the [start command](#start-the-server).

## One GPU

The single-card layout leaves more experts on the host or SSD. On long prompts, check SSD activity along with GPU load before diagnosing a slow prefill.

```bash
cd ~/strata
MODEL=models/hy4-flash
BASE="$MODEL/run.json"
PROFILE="$BASE"
vi "$PROFILE"
```

```json
{
  "model_name": "hy4-flash",
  "arch": "hy4flash",
  "backend": "cuda",
  "cwd": "build-cuda/flash_next",
  "exe": "strata-hy4",
  "tokenizer": "models/hy4-flash/tokenizer",
  "gpu": [0],
  "gpu_order": "as_given",
  "parallel": 1,
  "fit_max_tokens": true,
  "reasoning_effort": "high",
  "quant": "SQ-64",
  "drafting": "dfly2",
  "args": [
    "--native", "../../models/hy4-flash/Hy4-Flash-SQ-64.strata",
    "--engram", "../../models/hy4-flash/Hy4-Flash-Engram-Q8.strata",
    "--max-context", "262144",
    "--session-reuse", "1",
    "--ram-experts-gb", "36",
    "--engram-cache-mib", "512",
    "--kv", "q8",
    "--draft", "dfly2",
    "--vision", "../../models/hy4-flash/Hy4-Flash-Vision.strata"
  ],
  "env": {
    "STRATA_CPUEXP_COLD_CACHE_MB": "1280"
  }
}
```

After saving `run.json`, [start the server](#start-the-server).

## Two GPUs

The two-GPU profile lists the smaller card first in `"gpu": [1, 0]`. Strata passes `--gpus 1,0` within that visible device list, so the engine uses the larger card as its primary. Both cards share the same host expert and Engram budgets.

```bash
cd ~/strata
MODEL=models/hy4-flash
BASE="$MODEL/run-dual.json"
PROFILE="$BASE"
vi "$PROFILE"
```

```json
{
  "model_name": "hy4-flash",
  "arch": "hy4flash",
  "backend": "cuda",
  "cwd": "build-cuda/flash_next",
  "exe": "strata-hy4",
  "tokenizer": "models/hy4-flash/tokenizer",
  "gpu": [1, 0],
  "gpu_order": "as_given",
  "parallel": 1,
  "fit_max_tokens": true,
  "reasoning_effort": "high",
  "quant": "SQ-64",
  "drafting": "dfly2",
  "args": [
    "--native", "../../models/hy4-flash/Hy4-Flash-SQ-64.strata",
    "--engram", "../../models/hy4-flash/Hy4-Flash-Engram-Q8.strata",
    "--max-context", "262144",
    "--session-reuse", "1",
    "--ram-experts-gb", "36",
    "--engram-cache-mib", "512",
    "--kv", "q8",
    "--draft", "dfly2",
    "--vision", "../../models/hy4-flash/Hy4-Flash-Vision.strata"
  ],
  "env": {
    "STRATA_CPUEXP_COLD_CACHE_MB": "1280"
  }
}
```

{% include server-start.md %}

{% include server-checks.md model="hy4-flash" %}

## Performance tuning

**If a long prompt takes minutes to read, try grouping prompt chunks first.** Hy4 can spend much of that time fetching the same expert weights from storage. Processing several chunks while the weights are available reduced the wait for the first token from about **219 to 131 seconds** on a 130,933-token prompt. All four runs started with zero cached tokens. Generation after the first token showed no speed gain.

The test ran with a 36 GiB expert budget and grouped 63 full chunks into eight groups. It used about 0.91 GB of extra *pinned* RAM, which the operating system must keep in physical memory.

### Group prompt chunks

{% include tuned-copy.md %}

In the tuned copy, change `"--ram-experts-gb", "36"` to `"--ram-experts-gb", "34"` in `args`. This frees 2 GiB for pinned buffers and other allocations. Keeping fewer weights in RAM can increase SSD reads. Add `"HY4_LAYER_SPAN": "8"` to `env`. The engine processes up to eight full chunks through one layer before advancing to the next layer. With a short prompt that fits in one chunk, there is nothing to group.

Check the `[span]` line at startup. If one launch reports `layer spans off` and the next enables grouping, Hy4 rejects the previous [checkpoint](/localllm/setup/checkpoints/) because the execution settings differ. This can happen even with the same profile when available RAM changes.

{% include test-tuned.md %}

### How much RAM to spend on the SSD cache

If the SSD keeps supplying the same weights during generation, keeping more of them in RAM may help. The original profile sets aside up to 1,280 MiB for that purpose. Try a cache that grows when RAM is available and shrinks as the conversation needs more memory.

In the tuned copy, **replace** `"STRATA_CPUEXP_COLD_CACHE_MB": "1280"` with `"STRATA_CPUEXP_COLD_FLOOR_MB": "14336"`. Leaving both entries caps the cache at 1,280 MiB. The new value asks the engine to leave 14 GiB of RAM available. It allows another GiB of headroom. Other processes can still consume that memory, so watch the available column in `free -h` during a long request.

On a 3,689-token prompt with 2,048 generated tokens, the elastic cache ended at 1,356–1,386 MiB. Generation increased from 33.52–33.79 to 35.27–35.61 tokens/s. The long-prompt results overlapped. An earlier 8,192 MiB floor let available memory drop below the test’s 12 GiB minimum and the run stopped.

### When prompt chunks run separately

First check the `[span]` message. Leave these variables unset during a normal run. To investigate a slow prompt, change one setting at a time in `env` and compare time to first token.

- **Insufficient GPU space.** `HY4_LAYER_SPAN_MIN_MB` sets how much GPU memory must be available in the cache that holds the layer’s experts. The default is 512 MiB. Lowering the threshold can leave too little room to benefit from grouping.
- **Transfers and computation.** `HY4_LAYER_SPAN_XBUF=0` uses a single buffer for intermediate results, so copies run in sequence. `HY4_PF_PREFETCH=0` stops reading weights ahead of time. Test these separately to see how much the usual overlap saves.
- **CPU comparison.** `HY4_PF_COLD_GPU=0` sends work for experts read from storage to the CPU. Grouping requires that work to run on the GPU. Turn grouping off in both runs if you want to compare the CPU and GPU alone.

### When generation is slow

**If the CPU is busy**, compare `HY4_CPU_THREADS` values on the same task. Six workers were slower than twelve in the test. `STRATA_CPUEXP_SCHED=1` lets each expert start its next calculation as soon as its inputs are ready. This gained about 1.7% in a test with expert placement held fixed.

**If the primary GPU has spare capacity**, try `STRATA_HY4_DEC_COLD_GPU=1`. During generation and draft verification, the GPU computes results for experts read from storage. `STRATA_HY4_DEC_COLD_GPU_MB` sets the size of the pinned RAM buffer used to transfer their weights. This costs RAM and can change the answer through rounding. Check the generated code as well as tokens per second.

**If edits force a long reread**, try `STRATA_HY4_WINDOW_COPIES=1`. Hy4 normally keeps only a recent window of attention data for some layers. This setting saves an additional window in RAM so the engine can resume further back in a text prompt. It requires `--session-reuse 1` or a conversation cache. Check the `[windows]` log for memory use, then repeat an edit and compare reused tokens.

### Expert placement and diagnostics

For a [diagnostic trace](/localllm/setup/server-basics/#diagnostic-traces), start from the original profile with a fixed CPU cache. Leave layer grouping, GPU decoding of experts from storage and elastic caching off. The following variables help isolate specific costs.

- `HY4_FREEZE_PLACEMENT=1` keeps each expert on its initial device. The engine stops promoting experts into GPU memory and stops sending cache misses across PCIe. Use it for controlled comparisons, then remove it so placement can adapt again.
- `STRATA_CPUEXP_THP=1` asks Linux to use larger memory pages for CPU expert weights. Set it to `0` to skip the request. `STRATA_CPUEXP_COLLAPSE=1` also asks Linux to combine existing pages. Combining pages showed no clear speed gain.
- `STRATA_HY4_COUNT_COLUMNS=1` counts groups of four zero inputs in the final CPU calculation of each expert. This measures how much work a future optimization might skip.
- With two GPUs, `HY4_VCACHE_LEND_GB` controls how much space reserved for conversation history and images can temporarily hold experts. Keep the automatic estimate unless you are testing memory allocation. Test a long conversation and an image before relying on a manual value.
- `HY4_KV_GROW_OLD_GUARD=1` restores the previous check for sufficient GPU memory when the KV cache grows. Use it only to reproduce a difference between the two memory checks.

### Reuse across model switches

`--session-reuse 1` lets the running engine reuse a matching prefix. Restarting discards this in-memory state. With [managed checkpoints](/localllm/setup/checkpoints/#managed-checkpoints), the `hy4` family can restore text and image prompts, including the sliding window and sparse attention state. Hy4 still encodes each picture before it checks the saved prefix.
