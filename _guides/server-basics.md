---
title: "Understanding the Strata server"
short: Strata server
description: "Follow a request from the HTTP API to the engine. Read a run profile, plan GPU memory and check which settings apply."
date: 2026-12-23 16:07:00 +0100
step: 13
stage: serving
permalink: /localllm/setup/server-basics/
---

{% include chapter.html %}

The Strata server exposes a local HTTP API for a model running on your computer. A client such as Pi sends messages to the API. The server formats them for the selected model, starts the appropriate inference engine and returns its output as text or tool calls.

This chapter explains the settings shared by the server profiles. The [model pages](#choose-a-server) give the exact engine options, a complete JSON file for each GPU layout and tests you can run after startup.

## Where each setting belongs

Three inputs determine how a request runs.

| Input | What it controls | When it takes effect |
|---|---|---|
| Server command | Listening address, port, profile path and startup options | When the Python server starts |
| Run profile (`run.json`) | Engine, model files, GPU selection, context capacity and generation defaults | When the server reads the profile and starts the engine |
| Chat request | Messages, tools, images and generation options for one response | On each request |

For example, increasing a client’s output limit cannot enlarge the engine’s context window. To change the capacity, edit the engine options in the profile and restart the server. To ask for a shorter answer, the client can lower the output limit on a single request.

## The server command

Each model page sets `PROFILE` to the path of a JSON file. Once you have saved that file, the following command checks its syntax and starts the server from the Strata checkout.

```bash
cd ~/strata
jq -e 'type == "object"' "$PROFILE" >/dev/null &&
  terminal/.venv/bin/python -B terminal/serve/server.py \
    --engine strata --config "$PROFILE" \
    --host 127.0.0.1 --port 8095 --offline
```

The server starts only if `jq` reads a JSON object. The engine checks its own options when it starts. Python’s `-B` disables writing bytecode files. Some profiles append `--lazy` to defer loading the weights.

| Server option | Effect |
|---|---|
| `--engine strata` | Use the native inference backend. The profile selects the executable. |
| `--config` | Read the JSON file at the supplied path. We use `run.json` for one GPU and `run-dual.json` for two. The filenames are a convention. |
| `--host 127.0.0.1` | Accept connections on the local IPv4 loopback interface. A client on the same computer can connect. |
| `--port 8095` | Listen on TCP port 8095. A second server on the same address needs a different port, and its clients must use that port too. |
| `--offline` | Prevent Strata from fetching images over HTTP or HTTPS and starting its own MCP servers or tool subprocesses. |
| `--lazy` | Start the API first. The first inference request loads the model. Without this switch the examples load the model at startup. |

With `--offline`, a vision model can still process a screenshot that Pi sends as image data in the request. If Pi sends only a web URL for the image, Strata rejects the request. Pi can still use its own web search tools and MCP servers if its permissions allow them. The flag provides no system-wide network isolation.

## Reading a run profile

Save the JSON as UTF-8. Start by finding the model ID, the engine executable and its working directory. Then read the options passed to that executable. The exact fields depend on the engine.

| Profile field | How Strata uses it |
|---|---|
| `model_name` | Identifies the model in `/v1/models` and in the client’s `model` field. |
| `arch` | Selects model-family behavior such as prompt handling and sampling defaults. |
| `backend` | Identifies the compute backend. These guides use CUDA builds. |
| `quant` | Identifies the quantization of the weights. Changing the label does not convert the file. |
| `cwd` | Sets the engine’s working directory. `.` means the directory where you started the server. |
| `exe` | Locates the executable relative to `cwd`. Both [Strata geometries](/localllm/setup/strata/#what-gets-built) build a program called `strata`, so the directory matters. |
| `tokenizer` | Points to the server’s vocabulary, merge rules and chat template, relative to the launch directory. Some engines read them directly from the weights. |
| `args` | Supplies the starting list of native engine arguments. The server’s model adapter can add or adjust flags before launch. |
| `env` | Sets environment variables for the engine process. Use strings for the values, including `"1"` and `"0"`. |
| `parallel` | Requests concurrent inference slots where supported. The examples serve one request at a time even when both GPUs participate. |

### How relative paths work

The server resolves the tokenizer path from the directory where you start Python. The engine resolves its weight paths from `cwd`. For example, with the server running in `~/strata` and `cwd` set to `build-cuda/example`, the same directory has two relative paths.

| Read by | Path to the model directory |
|---|---|
| Server | `models/example/` |
| Engine | `../../models/example/` |

Moving the JSON file alone leaves both paths unchanged. Shell variables such as `$PWD` stay literal in JSON.

### How the engine receives options

Give each flag and each value in `args` its own string. For example, `["--chunk", "256"]` passes two arguments. A switch that takes no value occupies one entry. Use the spelling, units and number of arguments shown on the model page. Different engines can assign different meanings to the same flag.

To set an environment variable, add a top-level `env` object if it is missing. For example, write `OMP_NUM_THREADS=6` as `"OMP_NUM_THREADS": "6"` inside that object. Keep each key only once and preserve the other settings.

## GPU placement and memory

```bash
nvidia-smi --query-gpu=index,name,memory.total,memory.free --format=csv
free -h
```

The first command lists GPU indices, names and total and free video memory. The second reports system memory in human-readable units.

The reference desktop has a 16 GiB RTX 4070 Ti SUPER at index 0 and an 8 GiB RTX 4060 at index 1. Adapt the indices in `gpu` to match your hardware.

### Device order

The `gpu` field selects the physical devices visible to the engine. A single index such as `0` and a one-element list such as `[0]` select one card. With `"gpu_order": "as_given"`, Strata preserves the list order. CUDA then numbers those visible devices starting at zero.

| Profile selection | Engine device 0 | Engine device 1 |
|---|---|---|
| `[0]` | 16 GiB card | — |
| `[1]` | 8 GiB card | — |
| `[0, 1]` | 16 GiB card | 8 GiB card |
| `[1, 0]` | 8 GiB card | 16 GiB card |

Read device numbers in the engine arguments relative to this list. With `[1, 0]`, engine device 1 is the physical card at index 0. Check the startup log for the role assigned to each device.

### Layer parallelism

A layer transforms the current representation of a token and passes the result to the next layer. With a **layer split**, each card owns a consecutive range of layers. At the boundary the first card sends the intermediate values, called *activations*, to the second.

The engine may choose a boundary automatically or accept a manual split. A split can be expressed as a layer index or as a count per card. Check which convention your engine uses.

Allow room on each card for its weights, attention cache, working buffers and any drafter it runs. Free memory on one card cannot cover a shortfall on the other.

### Expert parallelism and peer caches

In a [mixture of experts](/localllm/setup/model-files/#why-are-only-3-billion-of-the-35-billion-parameters-active), a router selects a few smaller networks, called *experts*, for each token. **Expert parallelism** distributes work within a layer. The primary GPU can process some selected experts while the peer processes others. The engine combines their outputs before continuing.

A **peer cache** holds expert weights on the second GPU. An expert slot holds the weights for one expert in one layer. The benefit depends on which experts the model selects and how much work the second card can take over. Transfers and synchronization also cost time. Compare both layouts on the same workload.

## Image input

The [vision encoder and projector](/localllm/setup/model-files/#vision-and-the-mmproj-file) turn pixels into vectors that occupy positions in the prompt. A server can run a separate image reader and send the vectors to the engine, or the engine can read the image itself. The model page identifies the required files and where to configure them.

## Context and output budgets

The context window includes the formatted prompt and the tokens generated for the response. The prompt includes system instructions, conversation history, tool definitions, tool results and any image tokens.

| Example budget | Tokens |
|---|---:|
| Engine capacity | 262,144 |
| Reserved for generation | 65,536 |
| Maximum remaining for the formatted input | 196,608 |

The last row is an arithmetic upper bound. Leave room for template markers and any limits the engine applies. When the model generates reasoning tokens, those can also consume part of the output allowance.

Three limits apply at different stages.

- **Engine context** limits the whole request. Check the advertised capacity with `GET /v1/models`.
- **Chat `max_tokens`** caps generation for one response. A larger value cannot recover space already occupied by the prompt.
- **Image budget** limits the number of prompt positions used by a picture when the reader supports a token limit. A smaller image budget can save context at the cost of visual detail.

With `"fit_max_tokens": true`, the server can reduce the requested output allowance to fit the remaining space. A prompt that exceeds the window on its own still fails. The client decides when to compact a conversation. In Pi, configure the model’s context limit to match the server so that Pi can plan when to summarize older messages.

### Prefill and the KV cache

During **prefill**, the engine processes the prompt in chunks before generating the first token. Larger chunks process more tokens at once and may need larger temporary buffers. During **decode**, it generates the response. A model can generate quickly and still take a long time to answer the first request with a large prompt.

The **KV cache** holds attention keys and values from tokens the engine has already processed. A longer context can require more cache memory. An engine that supports a lower-precision cache can reduce that cost without changing the model file. On a later request, a compatible cached prefix can also reduce prefill time. Reuse across a model switch depends on [checkpoint support](/localllm/setup/checkpoints/#managed-checkpoints).

### Drafting and speculative decoding

During generation a drafter proposes a short sequence of tokens. The main model verifies the proposals together. The engine can save work when it accepts several tokens per pass. Low acceptance or an expensive drafter can make generation slower.

The `drafting` field, where supported, lets the server select a method and adjust the engine arguments. [MTP and DFlash2](/localllm/setup/model-files/#mtp-and-dflash2) use different weights. Check the startup log for the method that loaded and the request statistics for how many proposals the engine accepted.

## Which sampling values apply?

Strata [resolves sampling settings](https://github.com/dlaszlo/strata/blob/main/terminal/serve/server.py) separately for each field. For the profiles in this guide, check these sources in order, starting with the highest priority.

1. An explicit value in the chat request.
2. A shared setting saved through Strata Chat.
3. The optional `sampling` section of the selected profile.
4. The model family’s defaults for the current thinking mode, where available.
5. The engine’s built-in defaults for any remaining fields.

Suppose a profile sets `temperature` to 0.6 and `top_p` to 0.95. In this example request to `POST /v1/chat/completions`, replace `example-model` with the ID returned by `/v1/models`.

```json
{
  "model": "example-model",
  "messages": [
    {"role": "user", "content": "Explain the difference between a process and a thread."}
  ],
  "max_tokens": 512,
  "temperature": 1.0
}
```

The `messages` array holds the conversation in order. Each entry identifies the speaker in `role`. Its `content` can be a string or, for a picture, an array of text and image parts. The [profile tests](#test-text-and-image-input) use `"stream": false` to receive one complete JSON response.

With no shared overrides, the request uses **temperature 1.0** from the client and **top-p 0.95** from the profile. Omit the temperature field and the profile’s **0.6** applies again. A chat interface can display 1.0 even when it omits that field from the request.

| Setting | Effect on token selection |
|---|---|
| `temperature` | Lower positive values favor more likely tokens. Zero usually selects the highest-scoring token. |
| `top_k` | Limits the candidate set to the highest-scoring tokens. |
| `top_p` | Keeps enough of the most likely candidates to reach a cumulative probability threshold. |
| `min_p` | Filters candidates relative to the probability of the most likely token. |
| `presence_penalty` | A positive value discourages tokens that have already appeared. |

Set only the fields you want to override. Leaving a value unset lets the family choose a different default when the request changes its thinking mode.

### Reasoning effort

The profile can supply a default `reasoning_effort`. A client can send `reasoning_effort` in the request to select a level for one turn. The server and chat template determine how that level changes the model’s input. Several levels can produce the same prompt. Check the request and server log when comparing modes. The model list reports capacity and input types, so it cannot establish which effort level was applied.

## Starting and checking a server

The [build chapter](/localllm/setup/strata/#python-tools-for-the-next-steps) creates the Python environment used by the [server command](#the-server-command). Once the server is listening, keep that terminal open and use a second terminal for the tests.

For a direct connection, the OpenAI-compatible API base URL is `http://127.0.0.1:8095/v1`. The server also exposes diagnostic endpoints outside `/v1`.

| Request | What to check |
|---|---|
| `GET /health` | The server responds. With lazy loading, `loaded: false` is expected before inference. |
| `GET /v1/models` | The model ID, context length and advertised input types match the profile. |
| `GET /props` | Inspect the sampling defaults supplied by the server. |
| `POST /v1/chat/completions` | A short text request loads the engine and produces an answer. |

### Check the live settings

Compare `/v1/models` with the profile’s `model_name` and context capacity. For the first test, omit sampling options in the client. The `/props` endpoint shows the server’s thinking defaults with profile and shared overrides applied. Fields left to the engine can be absent. To check a specific turn, also inspect the request body and its reasoning mode.

### Test text and image input

Run the tests in Bash on Ubuntu. The [build prerequisites](/localllm/setup/strata/#start-with-the-toolchain) include `curl` and `jq`. In the examples, `--noproxy '*'` sends the request directly to the local server. The `--json @-` option reads JSON from standard input and sets the HTTP headers. Copy each block through the closing `EOF` line so Bash can insert the model ID and image data.

Each model page includes a test that uses the expected model ID and sends a short arithmetic request. This first request loads the weights when `--lazy` is active. The test then checks `/health` and the input types reported by `/v1/models`.

Both layouts for a model use the same ID. After the first response, the placement check uses `nvidia-smi --query-gpu` to list each card’s index, name and UUID. Match these IDs to the `gpu_uuid` entries from `--query-compute-apps`, which also reports process IDs and memory use. This confirms which cards the process uses. The engine startup log gives more detail about layer placement and cache sizes.

For a vision profile, the test also sends the 128 × 128 icon from the Strata checkout. Compare the reply with the image. For a text-only profile, the test checks that the endpoint advertises text input only.

### Check a tool call

Use the direct Strata server on `127.0.0.1:8095` for this check. It requires no API key. This example declares a function and checks the response without executing anything.

```bash
base=http://127.0.0.1:8095
model=$(curl --noproxy '*' -fsS "$base/v1/models" | jq -er '.data[0].id') &&
curl --noproxy '*' -sS --fail-with-body "$base/v1/chat/completions" --json @- <<EOF |
{
  "model": "$model",
  "messages": [{"role": "user", "content": "Call lookup_build once for build 42."}],
  "tools": [{"type": "function", "function": {
    "name": "lookup_build",
    "description": "Look up a build by its numeric ID.",
    "parameters": {
      "type": "object",
      "properties": {"id": {"type": "integer"}},
      "required": ["id"]
    }
  }}],
  "max_tokens": 2048,
  "stream": false
}
EOF
  jq -e 'if .error then error(.error.message) else .choices[0].message.tool_calls // [] end |
    length == 1 and
    .[0].function.name == "lookup_build" and
    (.[0].function.arguments | fromjson) == {"id": 42}'
```

Expect `true` for exactly one call to `lookup_build` with the number `42`. A text reply or a string argument such as `"42"` fails the check. To inspect an unexpected reply, replace the final `jq` filter with `jq '.choices[0]'`.

## Images in saved Strata chats

Strata's web chat keeps the original image in the open page. To limit browser storage, it saves the file name and, when available, a small preview. After the page reloads, you may still see the preview, but the next request includes only the text of that earlier message. If you pasted an image without a caption, the model receives an empty message followed by its previous answer.

Attach the original image again before asking a follow-up that depends on visual details. Restarting the server alone does not clear an image held in an open browser tab.

## Comparing profiles

First run the [API checks](#test-text-and-image-input) for your chosen layout. Keep that JSON as a baseline. Each model page ends with **Performance tuning**. The settings there cover earlier experiments on the [reference desktop](/localllm/introduction/#hardware-used-for-this-guide). Results depend on the build, hardware and workload.

| GPU layout | Original | Tuned copy |
|---|---|---|
| One | `run.json` | `run-tuned.json` |
| Two | `run-dual.json` | `run-dual-tuned.json` |

The commands use Bash. `MODEL` is the model directory, `BASE` is the original JSON and `PROFILE` selects which file the server reads. The expression `${BASE%.json}` removes the final `.json` so the shell can append `-tuned.json`. Changing `PROFILE` affects the next start.

Change one setting at a time in the copy. Restart the server and check the log for the active options before timing a request.

### What to measure

| Measurement | How to compare |
|---|---|
| Time to first token | Use the same prompt and record how many tokens came from the cache. Measure model loading separately. |
| Generation speed | Count tokens after the first and divide by the time from the first to the last. Record the output length and the accepted draft count. |
| End-to-end task time | Include loads, tool calls, retries and model switches. Check that the resulting patch passes the same tests. |

Try a short question, a substantial code edit and a long history with a small change near the end. Use the same model files, prompt, context limit, reasoning effort and sampling settings. For each task, run the original, the variant, the variant again and the original again. Start fresh for cold comparisons. To measure reuse, repeat the same sequence of turns inside each run. A shorter response or a previously cached prompt can easily account for an apparent speedup.

### Expert profiles

A **run profile** starts the server. An **expert profile** ranks mixture-of-experts weights for placement in GPU memory. Recording usage leaves the weights unchanged. A [checkpoint](#reuse-across-model-switches) saves calculations for a particular conversation.

When an engine supports recording expert use, keep those options in a separate `run-record.json`. The examples set `umask 077` so newly created files stay private for the rest of that shell session. A route trace can reveal sequences of expert choices.

Record several typical tasks, such as code reviews and edits. Use a fresh output filename, shut the server down cleanly and verify the recording before using it. Reserve a different task to evaluate the new ranking.

### Diagnostic traces

Use separate runs for instrumentation. On supported backends, `STRATA_EXPERT_RECORD` names a private JSONL output file. `STRATA_EXPERT_RECORD_MODE=counters` collects aggregate counts and `detailed` includes ordered routes and transfers. These traces use a [separate format](https://github.com/dlaszlo/strata/blob/main/docs/CACHE_REPLAY.md) from the placement files above.

Strata’s measurement tools use `STRATA_MANIFEST` for the engine’s description of its runtime configuration and `STRATA_MEASURE_STORAGE` to enable storage counters where supported. Leave them to the measurement tools for normal API runs.

## Reuse across model switches

An expert ranking survives a restart but contains no conversation. To reuse prompt calculations after unloading a model, the engine needs a compatible checkpoint and the client must resend the history. The profiles below work without a checkpoint manager. Once your server works, [check which types of state your engine can restore](/localllm/setup/checkpoints/#managed-checkpoints).

## Choose a server

Follow a model link to check its prerequisites, or jump directly to a configuration or test. In `vi`, press `i` to enter insert mode, paste the JSON, press `Esc`, then type `:wq` and press Enter to save and exit.

| Model | Profiles | Checks | Performance |
|---|---|---|---|
| [Ornith](/localllm/setup/server/) | [One GPU](/localllm/setup/server/#one-gpu) · [Two GPUs](/localllm/setup/server/#two-gpus) | [Test](/localllm/setup/server/#verify-the-loaded-model) | [Tuning](/localllm/setup/server/#performance-tuning) |
| [Qwen4](/localllm/setup/server/qwen4/) | [One GPU](/localllm/setup/server/qwen4/#one-gpu) · [Two GPUs](/localllm/setup/server/qwen4/#two-gpus) | [Test](/localllm/setup/server/qwen4/#verify-the-loaded-model) | [Tuning](/localllm/setup/server/qwen4/#performance-tuning) |
| [Nano](/localllm/setup/server/nano/) | [One GPU](/localllm/setup/server/nano/#one-gpu) · [Two GPUs](/localllm/setup/server/nano/#two-gpus) | [Test](/localllm/setup/server/nano/#verify-the-loaded-model) | [Tuning](/localllm/setup/server/nano/#performance-tuning) |
| [Tess](/localllm/setup/server/tess/) | [One GPU](/localllm/setup/server/tess/#one-gpu) · [Two GPUs](/localllm/setup/server/tess/#two-gpus) | [Test](/localllm/setup/server/tess/#verify-the-loaded-model) | [Tuning](/localllm/setup/server/tess/#performance-tuning) |
| [Inkling](/localllm/setup/server/inkling/) | [One GPU](/localllm/setup/server/inkling/#one-gpu) · [Two GPUs](/localllm/setup/server/inkling/#two-gpus) | [Test](/localllm/setup/server/inkling/#verify-the-loaded-model) | [Tuning](/localllm/setup/server/inkling/#performance-tuning) |
| [Comet](/localllm/setup/server/comet/) | [One GPU](/localllm/setup/server/comet/#one-gpu) · [Two GPUs](/localllm/setup/server/comet/#two-gpus) | [Test](/localllm/setup/server/comet/#verify-the-loaded-model) | [Tuning](/localllm/setup/server/comet/#performance-tuning) |
| [Hy4](/localllm/setup/server/hy4/) | [One GPU](/localllm/setup/server/hy4/#one-gpu) · [Two GPUs](/localllm/setup/server/hy4/#two-gpus) | [Test](/localllm/setup/server/hy4/#verify-the-loaded-model) | [Tuning](/localllm/setup/server/hy4/#performance-tuning) |
| [Muse](/localllm/setup/server/muse/) | [One GPU](/localllm/setup/server/muse/#one-gpu) · [Two GPUs](/localllm/setup/server/muse/#two-gpus) | [Test](/localllm/setup/server/muse/#verify-the-loaded-model) | [Tuning](/localllm/setup/server/muse/#performance-tuning) |
