---
title: "Configuring the Strata server for Qwen4"
short: Qwen4 server
description: "Choose a single-GPU MTP profile or a two-GPU DFlash2 profile. Test text and image input through the local API."
date: 2026-12-23 16:14:00 +0100
step: 15
stage: serving
permalink: /localllm/setup/server/qwen4/
---

{% include chapter.html %}

The single-GPU profile uses Qwen4’s MTP layer. The two-GPU profile uses OceanZ DFlash2 and keeps more experts in GPU memory.

[One GPU](#one-gpu) · [Two GPUs](#two-gpus) · [Start](#start-the-server) · [Test](#verify-the-loaded-model) · [Performance tuning](#performance-tuning)

## Files and prerequisites

Complete the [Qwen4 file checks](/localllm/setup/qwen4/#final-file-check). For two GPUs, also complete the [DFlash2 pack and vocabulary check](/localllm/setup/qwen4/#check-the-dflash2-files). If you prepared a BF16 projector, use `mmproj-BF16.gguf` in place of `mmproj-F16.gguf` in the selected JSON.

- **Trunk and pack.** Both `--native` and `--native-dense-gguf` point to `trunk40.gguf`. The engine reads different tensors from the same file. The directory passed to `--pack` supplies the tensor index and converted arrays. The server uses the tokenizer in `pack/tokenizer/`.
- **Lookup table.** `--ple-gguf` points to the original second shard. The conversion left its large IQ4_NL table in place. A complete `pack/` still needs this shard at run time.
- **Images.** The bare `--vision` switch enables image input on the language engine. In the `vision` block, `exe` selects the image reader, `model` points to the trunk for metadata and `mmproj` supplies the image weights. With `gpu: false` and `threads: 4`, the reader uses four CPU threads. Its `max_tokens` budget of 1,024 allows larger images than the 300-token encoder test. The 128 × 128 icon still uses only 16 positions.

## Choosing a layout

On the reference desktop, start with the two-GPU profile. Check the [device order and available memory](/localllm/setup/server-basics/#gpu-placement-and-memory). The examples use GPU 0 for the 16 GiB card and GPU 1 for the 8 GiB card. Choose [one GPU](#one-gpu) or [two GPUs](#two-gpus). Run only one server on port 8095 at a time.

Both profiles use `--lazy`. The HTTP API starts first and the first chat request loads the weights.

### Memory and expert placement

The language weights exceed the memory of the first card. Qwen4 is a mixture-of-experts model, so only some expert weights are used for each token. The engine can keep frequently used experts in GPU memory and serve others from system RAM.

| Setting | Effect |
|---|---|
| `--expert-profile` | Supplies Strata’s [bundled expert ranking](https://github.com/dlaszlo/strata/blob/main/terminal/data/qwen4_strp_ranks.bin) for initial placement. No calibration run is required. |
| `--expert-cache auto` | Lets the engine size the GPU expert cache according to available memory. |
| `--resident-experts` | Tries to keep the remaining experts in RAM and falls back to memory-mapped weights if necessary. |
| `--vram-reserve-mib 512` | Leaves a margin when sizing the cache. Other applications can still consume that memory. |
| `--kv int8` and `--kv-grow` | Request an 8-bit KV cache that grows as the conversation gets longer. This can leave more room for experts on short prompts. |
| `--prefill auto` | Lets the engine choose the prompt processing chunk size. |

### Context and sampling

Both profiles set `--max-context 262144` and use the top-level `effort` field to select `high`. Qwen4 reads this field when the profile omits `reasoning_effort`. The [Qwen4 template adapter](https://github.com/dlaszlo/strata/blob/main/terminal/serve/qwen4_dialect.py) supports `off`, `low`, `high` and `xhigh`. A request can override the default with `reasoning_effort`. Use `"none"` in the API to turn thinking off.

Both profiles omit `sampling` so [Strata](https://github.com/dlaszlo/strata/blob/main/terminal/serve/server_parts/http_api.py) can apply [Qwen’s recommended settings](https://huggingface.co/Qwen/Qwen4-35B-A3B) for each request. Both modes use min-p 0 and a repetition penalty of 1.0.

| Mode | Temperature | Top-p | Top-k |
|---|---:|---:|---:|
| Thinking | 1.0 | 0.95 | 20 |
| Thinking off | 0.7 | 0.8 | 20 |

The presence penalty is 0 with thinking on and 1.5 with thinking off. The `/props` endpoint shows the thinking defaults unless shared settings override them.

Save one of the following profiles in `vi`. Keep this terminal open for the [start command](#start-the-server).

## One GPU

`--mtp` points to the four files in `mtp-rt/`. The [engine](https://github.com/dlaszlo/strata/blob/main/engine/src/program/generate.cpp) uses `--spec 4` for the MTP verification window. `--spec-min-p 0.5` sets the confidence needed to extend a draft proposal. The request’s `min_p` filters output candidates separately.

```bash
cd ~/strata
MODEL=models/qwen4-35b-a3b
BASE="$MODEL/run.json"
PROFILE="$BASE"
vi "$PROFILE"
```

```json
{
  "model_name": "qwen4-35b-a3b-ud-q4_k_xl",
  "arch": "qwen4exp_q4_lite",
  "backend": "cuda",
  "cwd": ".",
  "exe": "build-cuda/q4_lite/strata",
  "tokenizer": "models/qwen4-35b-a3b/pack/tokenizer",
  "gpu": 0,
  "effort": "high",
  "drafting": "mtp",
  "args": [
    "--pack", "models/qwen4-35b-a3b/pack",
    "--native", "models/qwen4-35b-a3b/trunk40.gguf",
    "--native-dense-gguf", "models/qwen4-35b-a3b/trunk40.gguf",
    "--ple-gguf", "models/qwen4-35b-a3b/UD-Q4_K_XL/Qwen4-35B-A3B-UD-Q4_K_XL-00002-of-00002.gguf",
    "--expert-profile", "terminal/data/qwen4_strp_ranks.bin",
    "--expert-cache", "auto",
    "--resident-experts",
    "--prefill", "auto",
    "--max-context", "262144",
    "--kv-grow",
    "--kv", "int8",
    "--vram-reserve-mib", "512",
    "--mtp", "models/qwen4-35b-a3b/mtp-rt",
    "--spec", "4",
    "--spec-min-p", "0.5",
    "--vision"
  ],
  "vision": {
    "exe": "build-cuda/vision/bin/strata-vision",
    "model": "models/qwen4-35b-a3b/trunk40.gguf",
    "mmproj": "models/qwen4-35b-a3b/mmproj-F16.gguf",
    "gpu": false,
    "threads": 4,
    "max_tokens": 1024
  }
}
```

After saving `run.json`, [start the server](#start-the-server).

## Two GPUs

`gpu_order` preserves the order in `gpu`. The first visible device runs the main computation. The second device, selected by `--peer-device 1`, holds an additional cache of experts and can execute those experts during decoding. The cards retain separate memory limits.

- `--peer-prefill-rows 0` keeps prompt processing on the primary GPU.
- `STRATA_PEER_KV_GROW=1` allows the primary card’s KV cache to grow when a peer is present.
- `STRATA_PEER_HOT=0` disables the initial redistribution of highly ranked experts to the peer. The second card can still cache other experts.

In the `dflash2` section, `pack` names the draft weights, `family` selects the Qwen4 adapter and `tap: block-input` tells the drafter to read the inputs to the target layers. The [drafting code](https://github.com/dlaszlo/strata/blob/main/terminal/strata_control/drafting.py) translates the selected mode into engine arguments. Although the profile retains the original MTP settings, selecting `dflash2` replaces them for this run.

```bash
cd ~/strata
MODEL=models/qwen4-35b-a3b
BASE="$MODEL/run-dual.json"
PROFILE="$BASE"
vi "$PROFILE"
```

```json
{
  "model_name": "qwen4-35b-a3b-ud-q4_k_xl",
  "arch": "qwen4exp_q4_lite",
  "backend": "cuda",
  "cwd": ".",
  "exe": "build-cuda/q4_lite/strata",
  "tokenizer": "models/qwen4-35b-a3b/pack/tokenizer",
  "gpu": [
    0,
    1
  ],
  "effort": "high",
  "drafting": "dflash2",
  "args": [
    "--pack", "models/qwen4-35b-a3b/pack",
    "--native", "models/qwen4-35b-a3b/trunk40.gguf",
    "--native-dense-gguf", "models/qwen4-35b-a3b/trunk40.gguf",
    "--ple-gguf", "models/qwen4-35b-a3b/UD-Q4_K_XL/Qwen4-35B-A3B-UD-Q4_K_XL-00002-of-00002.gguf",
    "--expert-profile", "terminal/data/qwen4_strp_ranks.bin",
    "--expert-cache", "auto",
    "--resident-experts",
    "--prefill", "auto",
    "--max-context", "262144",
    "--kv-grow",
    "--kv", "int8",
    "--vram-reserve-mib", "512",
    "--mtp", "models/qwen4-35b-a3b/mtp-rt",
    "--spec", "4",
    "--spec-min-p", "0.5",
    "--vision",
    "--peer-device", "1",
    "--peer-prefill-rows", "0"
  ],
  "vision": {
    "exe": "build-cuda/vision/bin/strata-vision",
    "model": "models/qwen4-35b-a3b/trunk40.gguf",
    "mmproj": "models/qwen4-35b-a3b/mmproj-F16.gguf",
    "gpu": false,
    "threads": 4,
    "max_tokens": 1024
  },
  "gpu_order": "as_given",
  "env": {
    "STRATA_PEER_KV_GROW": "1",
    "STRATA_PEER_HOT": "0"
  },
  "dflash2": {
    "pack": "models/qwen4-35b-a3b/dflash2.pack",
    "family": "qwen4",
    "tap": "block-input"
  }
}
```

{% include server-start.md lazy=true %}

For the one-GPU profile, check for `Drafting: MTP` and `thinking level: high`. For two GPUs, look for the peer expert tier and `DFlash2 alone`. The `draft vocabulary:` line identifies the selected file. The server adjusts the verification window from 4 to 6 for this configuration.

{% include server-checks.md model="qwen4-35b-a3b-ud-q4_k_xl" %}

If you repeat this test in Strata's web chat after a page reload, [attach the image again](/localllm/setup/server-basics/#images-in-saved-strata-chats).

## Performance tuning

**Choose one question for each test.** To see whether a second card helps, run the same drafter on both layouts. To compare MTP with DFlash2, keep the GPU layout fixed. The two example profiles change both at once.

### Compare one and two GPUs

{% include tuned-copy.md %}

- **One GPU.** Complete the [DFlash2 file check](/localllm/setup/qwen4/#check-the-dflash2-files). Change `drafting` to `"dflash2"` and copy just the top-level `dflash2` object from [Two GPUs](#two-gpus). Preserve the single GPU and omit all peer options.
- **Two GPUs.** The original already selects DFlash2. Keep the same expert ranking as in the one-card test.

Check the startup line for `DFlash2 alone` **and the value of `--draft-conf`**. This threshold controls when the drafter stops proposing tokens for the current batch. Strata can choose a different threshold as the number of GPU-resident experts changes. On the reference desktop it selected 0.7 with one card and 0.35 with two.

For a comparison that isolates GPU placement, add this top-level field to **both tuned copies**, just above `"args"`. It pins the verification window and confidence threshold. Keep the same draft vocabulary and expert ranking on both runs.

```text
"user_args": ["--spec", "6", "--draft-conf", "0.35"],
```

Check the startup log again. Remove this field after the comparison to restore automatic selection.

{% include test-tuned.md %}

In an earlier comparison, **both** configurations used OceanZ DFlash2. The same three requests ran in sequence on each setup with thinking disabled, temperature zero and an output limit of 128 tokens. The desktop had 64 GiB of RAM.

| Measurement | 4070 Ti SUPER | 4070 Ti SUPER + 4060 |
|---|---:|---:|
| Short prompt, decode | 153.2 tokens/s | 196.9 tokens/s |
| 248,438-token prompt, prefill | 46.5 s | 47.2 s |
| Same long prompt, decode | 122.8 tokens/s | 127.2 tokens/s |
| Short prompt repeated after the long one, decode | 196.4 tokens/s | 198.3 tokens/s |

The second card helped most on the first short request. After the long prompt, repeating that request gave nearly the same speed on either layout. Each layout ran once with an earlier build and expert ranking.

### Coding and the draft vocabulary

If the engine rejects many draft tokens on code edits, check which vocabulary the drafter uses. Strata chooses a subset of Qwen4’s tokens based on the system locale. An English subset may be a better match for the identifiers and comments in a project. This setting only affects the proposed tokens. Qwen4 can still answer in any language it supports.

For a controlled comparison, keep the prompt, generation settings and hardware fixed. Save a copy of the dual profile as `run-dual-en.json`. In that copy, insert the following pair inside `args`, immediately before `"--peer-device", "1"`. Keep the trailing comma.

```text
"--mtp-draft-vocab", "terminal/data/draft_vocab_en.bin",
```

Set `PROFILE="$MODEL/run-dual-en.json"` and [start the server](#start-the-server). Confirm the selected file in the log. Compare correct edits, passing tests, acceptance rate and elapsed time on the same coding tasks.

### Save an expert ranking

When only part of the model fits in GPU memory, the choice of experts on the card can affect every generated token. A [workload-specific ranking](/localllm/setup/server-basics/#expert-profiles) gives priority to experts your coding tasks use often. If all experts fit, the engine may skip recording. Keep the drafter fixed and use a fresh filename for each recording.

{% include recording-copy.md %}

1. In `run-record.json`, keep the bundled `--expert-profile` as the starting order. Insert these entries at the **start** of `args`, before the first existing entry.

   ```text
   "--expert-profile-save", "models/qwen4-35b-a3b/learned.bin",
   "--expert-profile-save-every", "0",
   ```

2. [Start the recording profile](#start-the-server), send several representative coding requests, then stop the server with Ctrl+C. The value `0` saves only on clean exit. Without that override, the engine also checks between requests whether ten minutes have passed since the previous save. Leave `--adapt-every` and `--adapt-swaps` at their positive defaults so the engine can update expert placement.

3. Look for `expert profile saved to` in the engine log. Check the output with `ls -lh "$MODEL/learned.bin"`.
4. Check that the first four bytes of the new file spell `STRP` with `head -c 4 "$MODEL/learned.bin"`.

The engine normally puts experts already on the GPU first. To compare that order with one based purely on recorded use, add `"STRATA_PROFILE_SAVE_BY_HEAT": "1"` to `env` in a separate recording copy. Use a different output filename so you can test both rankings on the same task.

The [STRP writer](https://github.com/dlaszlo/strata/blob/main/engine/src/core/expert_cache.cpp) ranks layer/expert pairs. In a separate two-GPU trial, a ranking learned on one GPU increased generation from 237 to 271 tokens/s on a second coding task. On the recording task itself the change was 327 to 405 tokens/s. The answers differed. These rates compare two rankings used during development.

### Use the ranking on either layout

Return to the tuned profile with `PROFILE="${BASE%.json}-tuned.json"` and open it with `vi "$PROFILE"`. Replace the value after `--expert-profile` with `models/qwen4-35b-a3b/learned.bin`. Leave both save options in the recording copy only. Repeat the test on a request you held back from recording.

### When generation slows down

In the tuned copy, put variables in the top-level `env` object. Create it for the one-GPU profile. Keep the two existing peer settings on two GPUs. Restart after each change and compare the same task.

**If the engine frequently swaps experts**, try `"STRATA_EXCHANGE_ROTATE": "1"` first. The engine can exchange the roles of two memory buffers instead of copying the weights back into the original buffer. This works when the buffers are in *pinned* RAM, which the operating system keeps in physical memory for GPU transfers. On one GPU with DFlash2 and sampling, a coding task went from 254–256 to 267–282 tokens/s. If the same experts stay on the GPU throughout the task, there are few copies to save.

### When a long prompt delays the first token

The GPU can work on one layer while the engine prepares expert weights for the next. Preparing more weights in advance uses GPU memory that could otherwise keep experts on the card. Measure the wait for the first token and the generation speed that follows.

1. **Start with automatic sizing.** Set `"STRATA_PREFILL_STREAMED_SHARE": "1"`. When deciding how much memory to borrow for transfers, Strata checks how much of the data it actually needs to move is in pinned RAM. Counting all experts can give a misleading estimate because some already live on the card. With 130,935 input tokens, the first token arrived in 18.44 seconds, down from 19.52.
2. **To test a fixed size**, remove that override and set `"STRATA_PREFILL_RING": "384"`. The number requests 384 temporary slots for incoming experts. Compare it with `"96"`. In a separate long-prompt test, the wait fell from 19.50 to 18.43 seconds.
3. **If memory allows**, keep the 384 slots and add `"STRATA_NV_CHUNK": "16"`. With `--prefill auto`, eligible NVIDIA cards can process up to 16,384 tokens per chunk. The same test took 18.11 seconds. The fixed-size tests ran once per setting and produced different answers. Check the actual chunk size in the log and test the generated code.

### Diagnosing a bottleneck

Use `STRATA_PREFILL_TIMING=1` to see where time goes before the first token, `STRATA_DECODE_TIMING=1` for generation, or `STRATA_VERIFY_PROFILE=1` for checking draft proposals. Timing itself can affect speed. Keep the same measurements enabled on both runs.

Leave the following controls at their defaults for normal use.

- `"--pcie-frac", "0"` in `args` stops sending missing experts across PCIe for GPU computation. `STRATA_VERIFY_DEVICE_HITS=1` in `env` lets the GPU handle experts it already holds while checking draft tokens. Neither change showed a clear benefit in the one-card test.
- `STRATA_NO_ARENA_THP=1` skips the request for Linux to use larger memory pages for the engine’s main RAM allocation. Both earlier GPU profiles used it. Leave it unset to let Strata choose for the device.

### Reuse across model switches

Qwen4 supports [managed checkpoints](/localllm/setup/checkpoints/#managed-checkpoints) for text and images with a single engine stage. The launcher accepts the family keys `qwen4` and `qwen4one`. A peer GPU is compatible when `--peer-prefill-rows 0` keeps prompt processing on the primary card, as in the two-GPU profile.
