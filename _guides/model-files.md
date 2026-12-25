---
title: "Before you download a model"
short: Model files and formats
description: "Read a Hugging Face file list, choose a quantization and work out which weights need conversion."
date: 2026-12-23 00:28:00 +0100
step: 4
permalink: /localllm/setup/model-files/
---

{% include chapter.html %}

Open the [Qwen4 GGUF release](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/tree/252c8a4e6592fd0e6e9a603f0230eb55eddcbe5c). You will find several ways of storing the same model, a separate prediction layer and files for pictures. Downloading every file would take a lot of disk space. Downloading just the first file could leave the engine unable to start.

Start with one filename from that release.

```text
Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf
```

| Part | How to read it |
|---|---|
| `Qwen4` | The model family. The engine needs to understand its architecture. |
| `35B` | Roughly 35 billion parameters in the model. |
| `A3B` | Roughly 3 billion active parameters per token. |
| `UD-Q4_K_XL` | One of Unsloth's dynamic quantization presets. This determines how the weights are stored. |
| `00001-of-00002` | Part one of a two-file set. Each part is called a shard. |
| `.gguf` | The format of the file. |

## Who made the model, and who packaged it?

[Hugging Face Hub](https://huggingface.co/docs/hub/en/models-the-hub) hosts model repositories. A repository usually contains a **model card** describing the release, a **Files and versions** view listing the actual files, and a history of changes. Read the model card for the intended use, license, architecture and any special instructions.

The name before the slash identifies the publisher of that repository. In `unsloth/Qwen4-35B-A3B-GGUF`, **Unsloth** publishes a set of converted weights. The model family is Qwen4. The program running those weights in this guide is Strata.

### What does “version” mean here?

- **Model release.** The `1.5` in Ornith 1.5 identifies a model release. It matters when pairing language and vision weights.
- **Repository revision.** A revision identifies a particular state of the files. A publisher can replace a file while keeping its name. For Qwen4, one such update changed the prediction layer.
- **Quantization variant.** Two variants from the same revision can trade memory for precision in different ways.
- **Runtime version.** The engine has its own releases. A newer weight format may require changes in the engine.

Most downloads use [`hf download`](https://huggingface.co/docs/huggingface_hub/guides/cli) with explicit filenames. `uvx --from huggingface-hub` runs the CLI supplied by that Python package. [`--revision`](https://huggingface.co/docs/huggingface_hub/guides/download) selects a specific snapshot. Leaving it out fetches the current default branch, whose contents can change between installations. `--local-dir` chooses where to put it. Subdirectories such as `MTP/` remain part of the path.

When the publisher or the Strata catalog supplies a **SHA-256** digest, compare it with the file you downloaded. A matching digest tells you that the bytes match the reference. You still need to choose the right reference for your model and engine.

## Why are only 3 billion of the 35 billion parameters active?

A parameter is a learned number. A **tensor** groups numbers into an array, such as a matrix with 2,048 rows. Its **shape** gives the lengths of its dimensions. Its **data type** tells a program how to interpret the stored values.

In a [mixture of experts](https://huggingface.co/blog/moe) model, abbreviated **MoE**, some layers contain several alternative networks called experts. A router inside the model selects a subset for each token. Different tokens can take different routes.

Imagine the next tokens in a Python expression and in a paragraph of prose. They might use different experts. The engine still needs access to both sets of weights. **Budget storage for the whole model.** The active parameter count helps explain the amount of computation per token. It cannot tell you the download size or guarantee a particular generation speed.

The router inside an MoE layer operates on tensors. A server router such as llama-swap chooses a whole model for a request. These are two different levels of routing.

## What are GGUF and Safetensors?

| Format | What you will find | Example in this guide |
|---|---|---|
| [GGUF](https://huggingface.co/docs/hub/en/gguf) | Named tensors and metadata. A language GGUF can include architecture settings, a tokenizer and a chat template. | Ornith language weights, the Qwen4 shards and their separate image projectors |
| [Safetensors](https://github.com/huggingface/safetensors#format) | Binary tensor values with a JSON header describing names, types, dimensions and byte offsets. Model settings often come in a separate `config.json`. | Nano’s original checkpoint and the optional DFlash2 weights |
| `.strata` | A file prepared for a particular Strata engine. Check the family and the role of each file before pairing it with the others. | Inkling language and vision weights, Hy4 language weights, Engram table and image reader |
| Strata runtime files | The particular indexes and data layouts an engine expects. Their contents depend on the model. | Qwen4's `pack/` directory, `mtp-rt/` directory and DFlash2 `.pack` file |

A file extension identifies a container. It does not specify the job of the contents. A language GGUF, a projector GGUF and an MTP GGUF cannot substitute for one another.

### Why does one GGUF need conversion while another works directly?

Consider two engines that need the same rows of numbers. One reads a combined matrix. The other expects two named matrices and looks each one up separately. A converter can copy whole rows into the expected layout without changing a single weight value.

The Strata Qwen4 path does exactly that when it creates `trunk40.gguf`. The next tool builds an index and converts selected arrays to a different precision. These are separate operations. In the Ornith path, Strata already understands the supplied weights. Only the tokenizer needs exporting for the server.

## What does quantization change?

A **quantizer** represents a range of numbers with fewer distinct values. To see the cost, imagine a tiny block whose permitted values are multiples of 0.1. A weight of 0.36 becomes 0.4. The absolute difference is 0.04. Real block formats store scales and packed values together. The same principle explains why a smaller file can give slightly different predictions.

| Label | Meaning in these guides |
|---|---|
| `F32` or `FP32` | A 32-bit floating-point value occupies four bytes. The image reader writes its output in this format. |
| `F16` and `BF16` | Both use two bytes. BF16 gives more bits to the exponent for a wider range. F16 gives more bits to the fraction for finer precision near a value. |
| `Q8_0` | Blocks of 8-bit values plus a scale. Used for the separate Qwen4 MTP experts here. |
| `Q4_0` | Blocks of 4-bit values plus a scale. Used for many of the DFlash2 matrices. |
| `Q4_K_M` and `UD-Q4_K_XL` | Model-level presets that can mix several tensor types. The suffixes describe choices made by the quantizer. |

Here is a useful size estimate. Storing 35 billion values at two bytes each would take about **70 GB**. Four bits per value would require **17.5 GB** for those values alone. The real file also has scales, metadata and arrays kept at higher precision. Some models add large lookup tables. Use the actual file sizes when deciding what to download.

[Unsloth's dynamic quantization](https://unsloth.ai/docs/basics/unsloth-dynamic-2.0-ggufs) varies the precision used for different weights. That is why the Qwen4 example can contain Q8_0 and other tensor types even though its name includes `Q4`. The `q4_lite` option in the build chapter selects **engine dimensions**. It does not quantize a model.

## What else does a chat request need?

### Text, tokens and conversation history

The **chat template** lays out the system instructions, user messages, tool results and assistant replies. The **tokenizer** turns the resulting text into a sequence of integer IDs. The engine uses an **embedding table** to map IDs to vectors of numbers.

For Qwen4, another large table called **PLE** supplies information about token sequences to the layers. In this release it lives in the second shard. You still need that shard after creating the smaller runtime directories.

The **context window** limits how much input and generated text the model can handle in a request. The **KV cache** stores intermediate attention data so the engine can reuse work as the conversation grows. Context consumes memory in addition to the model weights. A model that starts with a short prompt may run out of memory when given a long file.

### Vision and the mmproj file

To read a screenshot, the model needs a compatible path from pixels to vectors. The **vision encoder** extracts features from patches of the image. A **projector** maps those features to vectors the language model can read. The filename `mmproj` stands for *multimodal projector*. For Ornith and Qwen4, that GGUF contains the weights of both the encoder and the projector. The same file processes every picture you send to that model.

A text token starts as an ID. An image token arrives as a vector. For the icon in the Qwen4 example the reader produces 16 vectors, each containing 2,048 values. Those image positions also occupy context. Matching dimensions alone do not guarantee compatibility. Use the projector released for your model.

### MTP and DFlash2

During ordinary generation the model chooses one token, then uses it to predict the next. In **speculative decoding**, a smaller component called the *drafter* proposes a sequence of tokens. This sequence is the *draft*. The main model, also called the *target*, checks several proposed tokens in one pass.

For example, suppose a drafter proposes four tokens. In greedy decoding, if the first two match the target’s choices and the third differs, the engine keeps the first two, emits the target’s third token and discards the fourth proposal. The next draft starts from that corrected sequence.

- **MTP** stands for *multi-token prediction*. Qwen4 has a dedicated prediction layer. The Strata path in this guide loads its weights separately. Ornith includes its prediction weights in the language GGUF.
- **DFlash2** is a separately trained drafter. The [Qwen4 example](/localllm/setup/qwen4/#prepare-the-oceanz-dflash2-pack) uses information from five layers of the main model to predict several positions in one block.

Drafting saves time only when the main model accepts enough proposals to cover the extra computation. The server profiles specify which drafter each configuration uses.

## Where the files go

The [build chapter](/localllm/setup/strata/#get-the-source) uses `~/strata` as the root of the checkout. In Bash, `~` expands to your home directory. Each chapter creates the directories it needs. Tess and Inkling share a vision file in `inkling-2-mini/`.

```text
~/strata/
├── engine/                 Engine source code
├── build-cuda/             Programs built on this machine
│   ├── q4_lite/            Qwen4 and standalone engines
│   ├── flash_next/         Ornith and the Hy4 build used here
│   └── vision/bin/         CPU image reader for Ornith and Qwen4
├── terminal/
│   ├── .venv/              Python environment
│   ├── tools/              Conversion and inspection tools
│   └── serve/              Model server
└── models/
    ├── ornith-1.5-35b-a3b/
    ├── qwen4-35b-a3b/
    ├── nemochonk-nano-95b-a7b/
    ├── tess-4.5-26b-a3b/
    ├── inkling-2-mini/
    ├── comet-60b-a12b/
    ├── hy4-flash/
    └── muse-glimmer-1.5-30b/
```

A fresh clone contains the source and tools. Compiling creates the build directories. Downloading and preparing the weights populates `models/`, which Strata excludes from Git. Keep that in mind before replacing a checkout. Cloning the repository again will not recover your model files.

### The tokenizer files

Ornith, Tess, Inkling, Hy4 and Muse put the server files in `tokenizer/`. Qwen4 puts them in `pack/tokenizer/`. Keep each export with the model that produced it. Nano can generate these files from `tekken.json` when the server starts. Comet reads its tokenizer and chat template directly from the GGUF.

| File | Purpose |
|---|---|
| `vocab.json` | Maps token strings to numeric IDs. |
| `merges.txt` | Lists the order in which the tokenizer joins smaller pieces. |
| `token_type.json` | Identifies the kind of each token, including control tokens. |
| `tokenizer.json` | Records the splitting rules, special IDs and vocabulary size for Strata. |
| `chat_template.jinja` | Formats messages and tool definitions the way this model expects. |

## Check the installation

The [build chapter](/localllm/setup/strata/#python-tools-for-the-next-steps) installs the Python environment once for all models. Check available disk space with `df -h ~/strata` before selecting a download. `uvx` fetches the [Hugging Face CLI](https://huggingface.co/docs/huggingface_hub/guides/cli) on first use.

Check the publisher’s license and access conditions on the model page. For gated downloads, accept the terms there and sign in with `uvx --from huggingface-hub hf auth login`.

Use the same Bash shell throughout a model guide so the path variables stay set. Each guide’s **What to keep** section shows the prepared directory. Use the SHA-256 checks in each guide to verify the downloads.

## Choose a download list

Follow a model name for download and conversion instructions. The last column shows how each vision encoder represents the same test icon. Disk estimates cover the base model and conversion outputs. Allow additional space for the build and any separate DFlash2 downloads.

| Model | Disk space | Downloads and preparation | Test with the 128 × 128 icon |
|---|---|---|---|
| [Ornith](/localllm/setup/ornith/) | 22 GiB | Use the Q4_K_M GGUF and BF16 projector directly. Export the tokenizer. | [CPU reader](/localllm/setup/ornith/#test-the-image-reader-on-its-own) · 16 × 2,048 |
| [Qwen4](/localllm/setup/qwen4/) | 70 GiB | Split the trunk from UD-Q4_K_XL, keep shard 2, pack MTP and use the F16 projector. Add OceanZ DFlash2 for the two-GPU profile. | [CPU reader](/localllm/setup/qwen4/#see-what-the-image-reader-sends-to-qwen4) · 16 × 2,048 |
| [Mistral 5 Nano](/localllm/setup/nano/) | 130 GiB | Get four Safetensors shards, the index, `params.json` and `tekken.json`. Convert the language weights and extract the vision weights. | [CPU reader](/localllm/setup/nano/#encode-the-strata-icon-on-the-cpu) · 25 × 3,072 |
| [Tess](/localllm/setup/tess/) | 18 GiB | Use the NVFP4 GGUF and Inkling vision file directly. Extract and convert the tokenizer. | [CPU and GPU](/localllm/setup/tess/#build-the-image-encoder-test) · 16 × 2,304 |
| [Inkling](/localllm/setup/inkling/) | 19 GiB | Get SQv2-20 and the shared reader. Convert the tokenizer and template. Both example profiles use DFlash2. | [CPU and GPU](/localllm/setup/inkling/#encode-the-test-icon-on-the-cpu-and-gpu) · 16 × 2,304 |
| [Comet](/localllm/setup/comet/) | 40 GiB | Use the single Q4_K_M GGUF directly, including its tokenizer and template. | [Text only](/localllm/setup/comet/#choose-the-file) |
| [Hy4](/localllm/setup/hy4/) | 122 GiB | Use the three native files for SQ-64, Engram and vision. Export the tokenizer from SQ-64. | [GPU reader](/localllm/setup/hy4/#image-encoding) · 20 × 3,072 |
| [Muse Glimmer](/localllm/setup/muse/) | 22 GiB | Use the Q4_K_M, Q4_0 draft and Q8_0 projector directly. Export the tokenizer. | [CPU reader](/localllm/setup/muse/#image-encoding) · 64 × 6,656 |

The dimensions give **vectors × numbers per vector**. Nano returns 25 image vectors and represents row endings separately as token IDs. Hy4 returns 16 image vectors plus four separator vectors in the same array. Each vision model’s server guide includes a test that sends the icon to the running model.
