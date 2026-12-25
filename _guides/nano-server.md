---
title: "Configuring the Strata server for Nano"
short: Nano server
description: "Run Mistral 5 Nano on one or two GPUs with the NemoChonk engine and a CPU image reader."
date: 2026-12-23 16:36:00 +0100
step: 16
stage: serving
permalink: /localllm/setup/server/nano/
---

{% include chapter.html %}

The [Nano preparation guide](/localllm/setup/nano/) produced a mixed BF16/MXFP4 GGUF and separate image weights. The native `strata-nemochonk` engine runs the language model.

[One GPU](#one-gpu) · [Two GPUs](#two-gpus) · [Start](#start-the-server) · [Test](#verify-the-loaded-model) · [Performance tuning](#performance-tuning)

## Files and prerequisites

The server reads `tekken.json` beside the GGUF named by `--model`. On first startup it creates the missing `tokenizer/` directory using the bundled NemoChonk template when no local template is present.

In `nano_vision`, `python` selects the interpreter in `.venv-nano` and `weights` points to `vision.safetensors`. The reader uses four CPU threads (`threads`) and limits the longer side to 1,008 pixels (`max_edge`).

With `nano_vision` configured, the server adds `--image-rows` to the engine command. This tells the engine to accept the vectors from the CPU encoder. Leave `--vision` out of both profiles.

## Choosing a layout

Choose two GPUs to reduce host memory use on the reference desktop. Generation speed depends on how often the model selects the experts on the second card. The primary holds the dense layers and the BF16 attention cache. The second card holds additional experts. The fixed slot counts are specific to the available memory. On a different machine, remove the `--fixed-expert-slots` option and its value together for the first run. Check available host memory as well, since the model is much larger than either card.

Check the [device order and available memory](/localllm/setup/server-basics/#gpu-placement-and-memory). The examples use GPU 0 for the 16 GiB card and GPU 1 for the 8 GiB card. Choose [one GPU](#one-gpu) or [two GPUs](#two-gpus). Run only one server on port 8095 at a time.

### Shared engine settings

| Option | Effect on both layouts |
|---|---|
| `--chunk 256`, `--kv bf16` | Process up to 256 prompt tokens at a time and store the attention cache in BF16. |
| `--cpu-threads 6` | Assign six CPU threads to experts on the host. The image reader has its own thread count. |
| `--deterministic` | Fix the accumulation order and expert placement for the vision and checkpoint paths. Sampling can still change the answer. |
| `--expert-profile off`, `--promote 0` | Load experts in numerical order and disable dynamic promotion. |
| `--elastic 0` | Keep the memory budgets for experts and the KV cache separate. |
| `--reuse-load-buffers` | Reuse temporary buffers while loading weights. |
| `--mtp 0`, `--lookup 0` | Disable both the prediction head and proposals based on earlier matching text. |

### Context and sampling

Both profiles use `--ctx 262144` and high reasoning effort. Strata applies [Mistral’s recommended sampling settings](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview) at every effort level. Temperature and top-p are both 1.0, and min-p is 0.005. The [Nano sampler](https://github.com/dlaszlo/strata/blob/main/terminal/serve/nemochonk_kind.py) leaves top-k unrestricted.

Save one of the following profiles in `vi`. Keep this terminal open for the [start command](#start-the-server).

## One GPU

GPU 0 holds 38 expert slots per mixture-of-experts layer. Expect more CPU work and higher host memory use than with an additional GPU.

```bash
cd ~/strata
MODEL=models/nemochonk-nano-95b-a7b
BASE="$MODEL/run.json"
PROFILE="$BASE"
vi "$PROFILE"
```

```json
{
  "model_name": "mistral-5-nano",
  "arch": "nemochonk",
  "backend": "cuda",
  "cwd": ".",
  "exe": "build-cuda/q4_lite/nemochonk/strata-nemochonk",
  "tokenizer": "models/nemochonk-nano-95b-a7b/tokenizer",
  "gpu": [0],
  "gpu_order": "as_given",
  "parallel": 1,
  "fit_max_tokens": true,
  "reasoning_effort": "high",
  "args": [
    "--model", "models/nemochonk-nano-95b-a7b/NemoChonk-Nano-95B-A7B-Preview-BF16-MXFP4.gguf",
    "--ctx", "262144",
    "--gpu-ids", "0",
    "--peer-auto", "0",
    "--fixed-expert-slots", "38",
    "--expert-profile", "off",
    "--deterministic",
    "--chunk", "256",
    "--cpu-threads", "6",
    "--kv", "bf16",
    "--elastic", "0",
    "--promote", "0",
    "--mtp", "0",
    "--lookup", "0",
    "--reuse-load-buffers"
  ],
  "nano_vision": {
    "python": ".venv-nano/bin/python",
    "weights": "models/nemochonk-nano-95b-a7b/vision.safetensors",
    "max_edge": 1008,
    "threads": 4
  }
}
```

After saving `run.json`, [start the server](#start-the-server).

## Two GPUs

The deterministic layout keeps 38 slots on the primary and 72 on the peer. `--gpu-ids 0` names the main GPU. `--peer-device 1` assigns the second card to expert work and `--peer-auto 0` keeps the roles fixed. `--peer-direct 1` uses direct PCIe signalling between the cards. Set it to `0` if the machine cannot use this path.

```bash
cd ~/strata
MODEL=models/nemochonk-nano-95b-a7b
BASE="$MODEL/run-dual.json"
PROFILE="$BASE"
vi "$PROFILE"
```

```json
{
  "model_name": "mistral-5-nano",
  "arch": "nemochonk",
  "backend": "cuda",
  "cwd": ".",
  "exe": "build-cuda/q4_lite/nemochonk/strata-nemochonk",
  "tokenizer": "models/nemochonk-nano-95b-a7b/tokenizer",
  "gpu": [0, 1],
  "gpu_order": "as_given",
  "parallel": 1,
  "fit_max_tokens": true,
  "reasoning_effort": "high",
  "args": [
    "--model", "models/nemochonk-nano-95b-a7b/NemoChonk-Nano-95B-A7B-Preview-BF16-MXFP4.gguf",
    "--ctx", "262144",
    "--gpu-ids", "0",
    "--peer-device", "1",
    "--peer-direct", "1",
    "--peer-auto", "0",
    "--fixed-expert-slots", "38,72",
    "--expert-profile", "off",
    "--deterministic",
    "--chunk", "256",
    "--cpu-threads", "6",
    "--kv", "bf16",
    "--elastic", "0",
    "--promote", "0",
    "--mtp", "0",
    "--lookup", "0",
    "--reuse-load-buffers"
  ],
  "nano_vision": {
    "python": ".venv-nano/bin/python",
    "weights": "models/nemochonk-nano-95b-a7b/vision.safetensors",
    "max_edge": 1008,
    "threads": 4
  }
}
```

{% include server-start.md %}

{% include server-checks.md model="mistral-5-nano" %}

## Performance tuning

**If adding a second GPU barely changes tokens per second, check which experts are on the cards.** On two coding tasks, one GPU with the most frequently used experts already in memory handled a larger share of the work than two GPUs loaded in numerical order.

### What the second GPU buys

At each of 28 layers, Nano selects ten out of 512 experts for the current token. The first card has space for 38 experts per layer and the second adds another 72. Even with both cards, most experts stay in system RAM. If a token needs one of those experts, the CPU still has work to do.

By default, these profiles fill the available slots in numerical order. Recording a typical coding session lets Strata put the most frequently selected experts on the cards first.

The table shows how often a selected expert would be on a GPU when replaying a code edit (1,024 output tokens) and a separate agent session (272 tokens).

| Placement | Code edit | Agent session |
|---|---:|---:|
| One GPU, numerical order | 8.0% | 8.5% |
| Two GPUs, numerical order | 21.2% | 21.1% |
| One GPU, ranked | 37.5% | 34.3% |
| Two GPUs, ranked | 64.5% | 65.0% |

The ranking reflects the tasks used to record it. Check how often it works for your own requests. After a reply, run this against the standalone server.

```bash
curl --noproxy '*' -fsS http://127.0.0.1:8095/metrics |
  jq '.requests[0] | {decode_tok_s, expert_hit_rate: .nemochonk.expert_hit_rate}'
```

An `expert_hit_rate` of 0.225 means that 22.5% of the experts selected during generation were already on a GPU. The CPU handled the rest. This measures expert placement. The separate `reused` count refers to prompt tokens.

The second card also reduces the estimated system RAM needed for expert weights from 41.31 to 35.04 GiB. That can be useful even when transfers and coordination between cards offset the speed gain.

### Record a Nano profile

Use [representative requests](/localllm/setup/server-basics/#expert-profiles) and a fresh output filename. Recording needs a writable expert profile, so this step uses text only.

{% include recording-copy.md %}

1. In `run-record.json`, change the value after `--expert-profile` from `off` to `models/nemochonk-nano-95b-a7b/coding.eprof`.
2. **Only in that copy**, remove the top-level `nano_vision` object and its preceding comma. Remove `"--deterministic"` and the `"--fixed-expert-slots"` pair including its count from `args`. Deterministic mode makes the profile read-only. Both the image reader and fixed slots require that mode.
3. [Start the server](#start-the-server), send several typical text requests, then stop it with Ctrl+C. The engine adds the new counts to any existing compatible file on exit. Check the header and size.

```bash
head -c 8 "$MODEL/coding.eprof"
echo
wc -c "$MODEL/coding.eprof"
```

Expect `NCEPROF1` and 114,704 bytes. The file has a 16-byte header and one 64-bit counter for each layer and expert.

### Apply the ranking on one or two GPUs

{% include tuned-copy.md %}

The copy starts from the original profile with images, fixed slots and deterministic execution enabled. Replace `"off"` after `--expert-profile` with `"models/nemochonk-nano-95b-a7b/coding.eprof"`. Leave the slot counts unchanged for the comparison.

{% include test-tuned.md %}

Look for `eprof=1` in the engine load line. A missing or unreadable ranking can leave the engine running with `eprof=0`.

### When generation is slow

For each token the CPU asks the GPU to run many small operations. A *CUDA graph* records a sequence of operations so the CPU can launch the group in one call. To test it, add `"--cuda-graph", "1"` to `args`. If the command line omits the option, `"STRATA_NC_CUDA_GRAPH": "1"` in `env` enables the same feature.

One test went from 51.52 to 51.88 tokens/s. That small difference gives little reason to change a working profile. Try it after testing expert placement, with the same ranking on both runs.

### When reading the prompt is slow

The two baseline profiles run experts that live in system RAM on the CPU. During a long prompt, both GPUs can spend much of their time waiting. Strata can copy the weights of those experts into temporary buffers on the primary GPU. Processing more tokens at once lets the GPU use each copy for several tokens.

On the reference RTX 4070 Ti SUPER (16 GiB) and RTX 4060 (8 GiB), edit `run-dual-tuned.json` after applying the ranking above.

1. Change `"--fixed-expert-slots", "38,72"` to `"--fixed-expert-slots", "34,76"` in `args`. Moving four slots per layer to the second GPU frees space on the first for the larger batches and transfer buffers.
2. Change `"--chunk", "256"` to `"--chunk", "2048"`. Keep `--ctx 262144` and the default VRAM reserve.
3. Add the following field at the top level, immediately before `"args"`.

```text
"env": {
  "STRATA_PCIE_COLD_PREFILL": "1"
},
```

Restart the server. In the engine log, look for `eprof=1`, `chunk=2048` and `cold experts over PCIe ON in 28 MoE layers`. After a long request, the `prompt pass` line should report a positive number of experts streamed. A value of `"0"` disables these transfers. Removing the variable restores automatic selection.

**Check both memory and answer quality.** The original 38/72 allocation ran out of space with 2,048-token batches and transfers enabled. In a separate 8,192-token comparison at 36/74 with a 0.25 GiB reserve, enabling transfers increased prompt throughput from 174 to 399 tokens/s. Generation went from 51.65 to 48.50 tokens/s. CPU and GPU calculations round differently, and the two answers diverged at token 88.

With the **34/76 profile** above and a 262,144-token context, two runs of the same 36,145-token coding prompt took 89.89 and 68.92 seconds to process (402 and 524 tokens/s). Linux had moved about 1.6 GiB of the engine's memory to swap during the slower run. The two runs generated 128 tokens at 43.9 and 45.8 tokens/s. These timings exclude loading the model.

The coding prompt was also used to build the expert ranking. Four separate Pi requests with the same profile generated 25.3–30.6 tokens/s, with GPU expert hit rates of 19.6–38.9%. Use a different task to estimate everyday speed.

### Reuse across model switches

The first request after changing the placement, chunk size or transfer setting needs a fresh prefill. Nano checks these settings before it accepts a saved checkpoint. Pi keeps the conversation.

For long text prompts, Nano saves the last full chunk boundary before the final token. With 2,048-token chunks this can leave up to 2,048 tokens to read again. In the 36,145-token test, a fresh process restored 34,816 tokens and read the remaining 1,329. This took 3.33 seconds after loading the model. All 128 output tokens matched the original run at the same seed. A follow-up that added 32 tokens still needed to process 1,361 tokens.

For [managed checkpoints](/localllm/setup/checkpoints/#managed-checkpoints), keep `--deterministic` in the profile. The [llama-swap configuration](/localllm/setup/llama-swap/#route-requests-to-nano) supplies the session directory. Nano compares the projected image rows before restoring a prompt that contains pictures. Setting `nano_vision.session_cache` to `true` also stores those projections in the private session directory so the reader can reuse them.
