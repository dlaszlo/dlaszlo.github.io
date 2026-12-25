---
title: "Configuring the Strata server for Muse Glimmer 1.5"
short: Muse Glimmer 1.5 server
description: "Run Q4_K_M on a large GPU or split it across 16 GiB and 8 GiB cards with a Q4_0 drafter and CPU vision."
date: 2026-12-23 16:41:00 +0100
step: 21
stage: serving
permalink: /localllm/setup/server/muse/
---

{% include chapter.html %}

The [Muse Glimmer preparation guide](/localllm/setup/muse/) provides three GGUF files and the exported tokenizer. The Q4_K_M language weights alone occupy 17.9 GiB. **Use two GPUs on the 16 + 8 GiB reference desktop.**

[One GPU](#one-gpu) · [Two GPUs](#two-gpus) · [Start](#start-the-server) · [Test](#verify-the-loaded-model) · [Performance tuning](#performance-tuning)

## Files and prerequisites

The engine reads the language GGUF through `--model`, the Q4_0 drafter through `--draft` and the Q8_0 projector through `--mmproj`. `--vision-mode cpu` runs the image reader on the CPU.

## Choosing a layout

Choose [one GPU](#one-gpu) only on a card with room for the language weights, draft model, KV cache and working buffers. The [two-GPU layout](#two-gpus) uses GPU 0 for the 16 GiB card and GPU 1 for the 8 GiB card. Check the [device order and available memory](/localllm/setup/server-basics/#gpu-placement-and-memory) before starting either server on port 8095.

### Context and sampling

Both profiles allocate 262,144 context positions (`--max-context 262144`), use `--kv q8_0` for the attention cache and process prompts in chunks of up to 1,024 tokens (`--prefill-chunk 1024`). [Meta](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B) recommends `high` or `xhigh` effort for coding and agent tasks. These profiles select `high`. Strata already applies Meta’s recommended temperature of 1.0, top-p of 0.95 and top-k of 64.

Save one of the following profiles in `vi`. Keep this terminal open for the [start command](#start-the-server).

## One GPU

I have not tested this single-card configuration under load. `--gpus 1` places the language model and drafter on the same device.

```bash
cd ~/strata
MODEL=models/muse-glimmer-1.5-30b
BASE="$MODEL/run.json"
PROFILE="$BASE"
vi "$PROFILE"
```

```json
{
  "model_name": "muse-glimmer-1.5-30b-q4_k_m",
  "arch": "muse-glimmer",
  "backend": "cuda",
  "cwd": ".",
  "exe": "build-cuda/q4_lite/strata-glimmer",
  "tokenizer": "models/muse-glimmer-1.5-30b/tokenizer",
  "gpu": [0],
  "gpu_order": "as_given",
  "parallel": 1,
  "fit_max_tokens": true,
  "reasoning_effort": "high",
  "args": [
    "--model", "models/muse-glimmer-1.5-30b/Muse-Glimmer-1.5-30B-Q4_K_M.gguf",
    "--draft", "models/muse-glimmer-1.5-30b/dflash-Muse-Glimmer-1.5-30B-Q4_0.gguf",
    "--gpus", "1",
    "--max-context", "262144",
    "--kv", "q8_0",
    "--prefill-chunk", "1024",
    "--parallel", "1",
    "--mmproj", "models/muse-glimmer-1.5-30b/mmproj-Muse-Glimmer-1.5-30B-Q8_0.gguf",
    "--vision-mode", "cpu"
  ]
}
```

After saving `run.json`, [start the server](#start-the-server).

## Two GPUs

Here `--gpus 2` gives the number of cards. The CUDA engine supports one request at a time across two cards, so keep `--parallel 1`. The 52 layers are numbered from zero. `--split-layer 43` identifies the first layer on the second card.

```text
GPU 0  16 GiB    layers 0–42
                      ↓ activations
GPU 1   8 GiB    layers 43–51
```

`GLIMMER_DRAFT_DEVICE=tail` places the drafter on the card with the final layers. At 256K with the tuned profile below, a short request left 544 MiB free on the 16 GiB card and 986 MiB on the 8 GiB card. Moving layer 43 back to the first card left only 104 MiB free there. This check covered startup and a short reply. It did not fill the context window.

```bash
cd ~/strata
MODEL=models/muse-glimmer-1.5-30b
BASE="$MODEL/run-dual.json"
PROFILE="$BASE"
vi "$PROFILE"
```

```json
{
  "model_name": "muse-glimmer-1.5-30b-q4_k_m",
  "arch": "muse-glimmer",
  "backend": "cuda",
  "cwd": ".",
  "exe": "build-cuda/q4_lite/strata-glimmer",
  "tokenizer": "models/muse-glimmer-1.5-30b/tokenizer",
  "gpu": [0, 1],
  "gpu_order": "as_given",
  "parallel": 1,
  "fit_max_tokens": true,
  "reasoning_effort": "high",
  "args": [
    "--model", "models/muse-glimmer-1.5-30b/Muse-Glimmer-1.5-30B-Q4_K_M.gguf",
    "--draft", "models/muse-glimmer-1.5-30b/dflash-Muse-Glimmer-1.5-30B-Q4_0.gguf",
    "--gpus", "2",
    "--split-layer", "43",
    "--max-context", "262144",
    "--kv", "q8_0",
    "--prefill-chunk", "1024",
    "--parallel", "1",
    "--mmproj", "models/muse-glimmer-1.5-30b/mmproj-Muse-Glimmer-1.5-30B-Q8_0.gguf",
    "--vision-mode", "cpu"
  ],
  "env": {
    "GLIMMER_DRAFT_DEVICE": "tail"
  }
}
```

{% include server-start.md %}

{% include server-checks.md model="muse-glimmer-1.5-30b-q4_k_m" %}

## Performance tuning

**Check free memory on each GPU before moving layers.** A split that leaves more room on the first card can crowd out the drafter on the second. Changing placement can also change the answer and how many proposed tokens the main model accepts. Compare the same task and record the output length and the number of accepted proposals alongside tokens per second.

### Prompt chunks and weight placement

{% include tuned-copy.md %}

Choose one change in `args` for the problem you see.

- **Memory runs low during prompt processing.** Try `--prefill-chunk 512` in place of `1024` on either layout. Smaller batches can reduce temporary memory use, but processing more batches can delay the first token. Check both memory and time.
- **The first card is full but the second has space.** On two cards, try `--split-layer 42` in place of `43`. This moves one layer to the second GPU. Leave `GLIMMER_DRAFT_DEVICE=tail` in `env` and check the remaining memory on that GPU after the drafter loads.
- **A single card is short on space.** `--cpu-ffn auto` lets the engine assign part of each layer’s feed-forward computation to the CPU. This can save GPU memory at the cost of CPU work and transfers. The single-card configuration remains unverified on a 16 GiB GPU.

{% include test-tuned.md %}

### Repeated code and suffix proposals

When editing an existing function, the model may copy many unchanged lines. Muse can look for the last few generated tokens in the earlier text and propose the passage that followed them. The main model checks the proposal. This feature is called *suffix matching*.

**For new code, keep the standard settings.** If the task involves a lot of copying, choose a test that matches how you generate replies.

- With greedy decoding (`temperature: 0`), compare `--suffix 1` and `--suffix 0` in `args`. This isolates the effect of matching earlier text.
- With sampling, the standard verifier skips these matches even with `--suffix 1`. Keep that flag and compare the default with `"GLIMMER_SPEC_MODE": "ze"` in `env`. This changes both how proposals are checked and whether earlier text can supply them.

The following sampled tests used a development build with the same one-pass Q4_0 drafter on both sides, a split at layer 18 and the larger GPU running the final layers. Compare the two columns within each row.

| Task and context capacity | Standard | `ze` with suffix matching |
|---|---:|---:|
| Copy existing SQL, 32,768 tokens | 114.03–114.21 tokens/s | 357.43–357.57 tokens/s |
| Write Python, 131,072 tokens | 54.37–54.45 tokens/s | 51.88–51.91 tokens/s |

Copying was much faster. Writing Python was about 4.6% slower and the answers differed. Each sampled task used one seed, so check the generated code on several tasks of your own.

### Draft speed and conversation reuse

These optional settings require a CUDA build of the fork that includes both changes. Check the executable you will actually start. An older binary can silently ignore an unknown environment variable.

```bash
cd ~/strata
strings build-cuda/q4_lite/strata-glimmer | grep -E '^GLIMMER_(Q4_0_ONE_PASS|REWIND_TOKENS)$'
```

Add only the options printed by that check. In the tuned profile, set one variable at a time in the top-level `env` object. Keep `GLIMMER_DRAFT_DEVICE` set to `tail` on two GPUs. For example, after checking each setting separately, the two-GPU block looks like this.

```text
"env": {
  "GLIMMER_DRAFT_DEVICE": "tail",
  "GLIMMER_Q4_0_ONE_PASS": "1",
  "GLIMMER_REWIND_TOKENS": "2048"
}
```

**Faster drafting.** When the drafter predicts several tokens, the GPU may read the same weights multiple times. On Ada GPUs, `GLIMMER_Q4_0_ONE_PASS=1` reads the Q4_0 draft weights once for groups of 4–16 positions. Check the startup log for `q4_0_one_pass` and a positive number of drafter matrices. In an earlier 128K test with a split at 44, Q8_0 KV and 107,161 input tokens, greedy generation rose from 47.47 to 56.72 tokens/s in one run per setting. The token count (350), output digest and draft acceptance counts matched.

**Faster follow-ups.** After a long reply, the engine may have overwritten the history it needs to reuse the prompt. `GLIMMER_REWIND_TOKENS=2048` keeps extra history in GPU memory for this case. It leaves the model’s attention window unchanged. A repeated request reused 3,621 tokens and reached its first token in 0.044 seconds versus about 2.4 seconds. The extra history lasts only while the engine runs. Check free memory on both cards after loading, then edit a recent turn and compare the number of reused prompt tokens.

### Reuse across model switches

For [managed checkpoints](/localllm/setup/checkpoints/#managed-checkpoints), the launcher uses the `muse` family key with `--parallel 1`. A matching checkpoint can skip image encoding and restore both the main model’s attention cache and the DFlash2 cache. A change to the image file can cause a cache miss even if the picture looks the same.
