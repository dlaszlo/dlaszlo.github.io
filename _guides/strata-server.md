---
title: "Configuring the Strata server for Ornith"
short: Ornith server
description: "Connect the Ornith engine, tokenizer and CPU image reader. Check the local HTTP API before loading the model."
date: 2026-12-23 15:05:00 +0100
step: 14
stage: serving
permalink: /localllm/setup/server/
---

{% include chapter.html %}

Both profiles run [Ornith 1.5](/localllm/setup/ornith/) with a CPU image reader. The two-GPU profile adds a second cache for expert weights.

[One GPU](#one-gpu) · [Two GPUs](#two-gpus) · [Start](#start-the-server) · [Test](#verify-the-loaded-model) · [Performance tuning](#performance-tuning)

## Files and prerequisites

Use the `flash_next` executable with the exported tokenizer and CPU image reader. The `q4_lite` build produces an executable with the same name for a different geometry. Use `"arch": "qwen35moe"` for Ornith. This is the architecture name Strata uses to select the model adapter.

The `vision` block starts the reader named by `exe`. Its `model` field points to the same GGUF as `--native` for language model metadata. The separate `mmproj` file contains the BF16 image weights. With `gpu` set to `false` and `threads` set to 4, the reader runs on four CPU threads. Its `max_tokens` sets a budget of 300 image positions. The [128 × 128 icon test](/localllm/setup/ornith/#test-the-image-reader-on-its-own) used 16.

## Choosing a layout

For short prompts, start with [one GPU](#one-gpu). If you regularly send long documents or large codebases, try [two GPUs](#two-gpus). On the reference desktop, one card generated tokens faster on the two shorter prompts. Both cards together gave the fastest response on the longest prompt.

The December 19, 2026 text tests used the same three prompts in sequence with a 262,144-token context limit. The table shows two runs on the RTX 4070 Ti SUPER and one run with the RTX 4060 added.

| Prompt tokens | Measurement | One GPU | Two GPUs |
|---:|---|---:|---:|
| 494 | Tokens/s | 84.33–91.34 | 73.69 |
| 3,759 | Tokens/s | 95.20–96.08 | 93.43 |
| 130,924 | Tokens/s | 47.20–47.21 | 53.00 |
| 130,924 | Time to first token | 589–594 s | 434 s |

The longest prompt reused no cached tokens in any run. The two-GPU run produced its first token about 158 seconds earlier than the single-GPU average. All three replies differed between layouts. With only one two-GPU run, the results give no reliable cutoff for switching cards or evidence about answer quality.

Check the [device order and available memory](/localllm/setup/server-basics/#gpu-placement-and-memory). The examples use GPU 0 for the 16 GiB card and GPU 1 for the 8 GiB card. Run only one server on port 8095 at a time.

### Shared engine settings

Both profiles use `--lazy`. The HTTP API starts first and the first chat request loads the weights.

| Option | Purpose |
|---|---|
| `--native` | Read the language weights directly from the Q4_K_M GGUF. |
| `--max-context 262144` | Set the context window to 256K tokens. The prompt, image tokens and generated output share this budget. |
| `--prefill auto` | Let the engine choose how to process the prompt. |
| `--kv fp8` | Use the Ornith engine’s 8-bit KV cache. The engine calls this option `fp8` and stores scaled INT8 values. The weight file stays unchanged. |
| `--mtp 2` | Load Ornith's built-in prediction weights so the engine can verify two proposals at a time on eligible requests. |
| `--vision` | Allow the engine to receive image embeddings from the server. |

### Context and sampling

The [Ornith GGUF model card](https://huggingface.co/ornith-ai/Ornith-1.5-35B-A3B-GGUF) recommends a temperature of 0.6, a top-p of 0.95 and a top-k of 20 for general use. These values apply when the client and shared settings leave them unset. See [how Strata chooses sampling values](/localllm/setup/server-basics/#which-sampling-values-apply).

With MTP enabled and no sampling settings, Strata defaults to greedy decoding for `qwen35moe`. Both profiles set `temperature` and `top_p` to the values above and disable the [family’s presence penalty](https://github.com/dlaszlo/strata/blob/main/terminal/serve/server_parts/http_api.py) of 1.5. The family already uses `top_k` 20 in both thinking modes.

**Sampling and MTP.** With the default [Ornith engine settings](https://github.com/dlaszlo/strata/blob/main/engine/src/qwen35/q36_engine.cu), a request at temperature 0.6 generates one token at a time. To try MTP on a single request, send `"temperature": 0` in the chat request and keep repetition, frequency and presence penalties neutral. This selects the highest-scoring token at each step (greedy decoding). To measure the effect of MTP alone, compare `--mtp 0` and `--mtp 2` at the same zero temperature.

### Context size and thinking

On a 16 GiB GPU, Strata may estimate 11.5 GiB for conversation memory at 256K and suggest a smaller context. The [startup estimate](https://github.com/dlaszlo/strata/blob/main/terminal/strata_control/own_path_fit.py) assumes 32-bit keys and values. The [Ornith engine](https://github.com/dlaszlo/strata/blob/main/engine/src/qwen35/q36_engine.cu) uses the 8-bit setting in this profile. Keep `--max-context 262144` and check memory use on the first inference request. If the single card runs out of memory, use the two-GPU profile.

Both profiles leave `reasoning_effort` unset. The chat template exported from the Ornith GGUF opens a thinking block by default. Rendering the same user message with `low`, `medium`, `high` and `xhigh` produced identical prompts. Sending `"reasoning_effort": "none"` in a chat request closed the thinking block immediately.

Save one of the following profiles in `vi`. Keep this terminal open for the [start command](#start-the-server).

## One GPU

The GGUF exceeds 16 GiB, so some weights stay in system memory.

```bash
cd ~/strata
MODEL=models/ornith-1.5-35b-a3b
BASE="$MODEL/run.json"
PROFILE="$BASE"
vi "$PROFILE"
```

```json
{
  "model_name": "ornith-1.5-35b-a3b-q4_k_m",
  "arch": "qwen35moe",
  "cwd": ".",
  "exe": "build-cuda/flash_next/strata",
  "tokenizer": "models/ornith-1.5-35b-a3b/tokenizer",
  "gpu": 0,
  "sampling": {
    "temperature": 0.6,
    "top_p": 0.95,
    "presence_penalty": 0
  },
  "args": [
    "--native", "models/ornith-1.5-35b-a3b/Ornith-1.5-35B-Q4_K_M.gguf",
    "--max-context", "262144",
    "--prefill", "auto",
    "--kv", "fp8",
    "--mtp", "2",
    "--vision"
  ],
  "vision": {
    "exe": "build-cuda/vision/bin/strata-vision",
    "model": "models/ornith-1.5-35b-a3b/Ornith-1.5-35B-Q4_K_M.gguf",
    "mmproj": "models/ornith-1.5-35b-a3b/mmproj-Ornith-1.5-35B-BF16.gguf",
    "gpu": false,
    "threads": 4,
    "max_tokens": 300
  }
}
```

After saving `run.json`, [start the server](#start-the-server).

## Two GPUs

GPU 0 runs the main computation. With `gpu_order` set to `as_given`, `--peer-device 1` selects the second listed GPU for an additional expert cache.

```bash
cd ~/strata
MODEL=models/ornith-1.5-35b-a3b
BASE="$MODEL/run-dual.json"
PROFILE="$BASE"
vi "$PROFILE"
```

```json
{
  "model_name": "ornith-1.5-35b-a3b-q4_k_m",
  "arch": "qwen35moe",
  "cwd": ".",
  "exe": "build-cuda/flash_next/strata",
  "tokenizer": "models/ornith-1.5-35b-a3b/tokenizer",
  "gpu": [0, 1],
  "sampling": {
    "temperature": 0.6,
    "top_p": 0.95,
    "presence_penalty": 0
  },
  "args": [
    "--native", "models/ornith-1.5-35b-a3b/Ornith-1.5-35B-Q4_K_M.gguf",
    "--max-context", "262144",
    "--prefill", "auto",
    "--kv", "fp8",
    "--mtp", "2",
    "--vision",
    "--peer-device", "1"
  ],
  "vision": {
    "exe": "build-cuda/vision/bin/strata-vision",
    "model": "models/ornith-1.5-35b-a3b/Ornith-1.5-35B-Q4_K_M.gguf",
    "mmproj": "models/ornith-1.5-35b-a3b/mmproj-Ornith-1.5-35B-BF16.gguf",
    "gpu": false,
    "threads": 4,
    "max_tokens": 300
  },
  "gpu_order": "as_given"
}
```

{% include server-start.md lazy=true %}

{% include server-checks.md model="ornith-1.5-35b-a3b-q4_k_m" %}

## Why Chat may display a different temperature

The [Strata Chat interface](https://github.com/dlaszlo/strata/blob/main/terminal/serve/web/app.js) can still display 1.0. With top-p at 0.95 and top-k at 20, it treats both 1.0 and the older 0.6 as untouched defaults. On a normal chat turn it then omits all three fields, so the server uses the values shown by `/props`.

Changing just top-k or top-p can cause Chat to send all three values, including the displayed temperature. To check a specific turn, open the browser's developer tools, select **Network** and inspect the request payload for `/v1/chat/completions`. An explicit `temperature` in that payload overrides the server default.

## Performance tuning

**Both profiles already use the faster setting for long conversations.** You can leave the attention settings alone. As Ornith generates each token, several parts of the model (attention heads) consult the same [cached conversation history](/localllm/setup/server-basics/#prefill-and-the-kv-cache). By default, eight heads share a single read of that data. The older implementation reads it separately for each head.

On one GPU with 130,924 input tokens, sharing those reads increased generation from **14.44–14.55 to 47.20–47.21 tokens/s**. All four runs produced the same answer. The wait for the first token stayed close to ten minutes. With just 494 input tokens, the speed ranges overlapped.

### Reproduce the comparison

{% include tuned-copy.md %}

To make the defaults explicit, add this field alongside `sampling` in the copy. The first entry lets attention heads share a read. The second lets the engine share that read across proposed tokens when it checks several at once.

```text
"env": {
  "STRATA_Q36_ATTN_PER_HEAD": "0",
  "STRATA_Q36_ATTN_ROWS": "1"
}
```

For the older behavior, temporarily change `STRATA_Q36_ATTN_PER_HEAD` to `"1"`. Compare generation speed with the original profile on the same GPU and prompt. Restore `"0"` before trying any of the options below.

{% include test-tuned.md %}

### When to try other settings

These are separate experiments. Change one entry in `env` at a time and restart the server between runs.

**When testing MTP.** With the [sampling settings above](#context-and-sampling), Ornith normally generates one token at a time, so changing `STRATA_Q36_ATTN_ROWS` has no effect on those steps. If MTP is checking several proposed tokens together, set `"STRATA_Q36_ATTN_ROWS": "0"` to measure the cost of reading the history separately for each position. Attention heads still share each read.

**When the first token takes too long.** During prompt processing, `"STRATA_Q36_ATTN_GQA_GEMM": "1"` lets attention heads that use the same history work together in one calculation. This can reduce memory reads. It also changes rounding, and both short tests produced different answers. Leave it off unless you can check answer quality as well as time to first token.

**When fewer than half of a layer’s experts fit on the GPU.** By default, Ornith transfers the layer’s expert weights from system RAM in one large copy. Setting `"STRATA_Q36_STREAM_MIXED": "1"` reuses weights already on the GPU and transfers only the rest. Several smaller copies can take longer, so compare prompt processing times. **Remove the entry to restore automatic selection.** The engine checks whether the variable exists, so even `"0"` enables it.

### Reuse across model switches

With [managed checkpoints](/localllm/setup/checkpoints/#managed-checkpoints), the launcher uses the `ornith` key. The engine compares the projected image rows and their positions before reusing a prefix. It keeps each image intact and usually processes the last eight tokens again to allow for changes to the assistant opening.
