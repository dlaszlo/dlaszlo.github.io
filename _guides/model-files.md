---
title: "Before you download a model"
short: Model files and formats
description: "Read a Hugging Face file list, choose a quantization and work out which weights need conversion."
date: 2026-12-23 00:28:00 +0100
step: 3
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

You can now ask four useful questions. Who published these particular bytes? Can the engine read them? Will they fit? What else does the model need?

## Who made the model, and who packaged it?

[Hugging Face Hub](https://huggingface.co/docs/hub/en/models-the-hub) hosts model repositories. A repository usually contains a **model card** describing the release, a **Files and versions** view listing the actual files, and a history of changes. Read the model card for the intended use, license, architecture and any special instructions.

The name before the slash identifies the publisher of that repository. In `unsloth/Qwen4-35B-A3B-GGUF`, **Unsloth** publishes a set of converted weights. The model family is Qwen4. The program running those weights in this guide is Strata. All three names answer different questions.

### What does “version” mean here?

- **Model release.** The `1.5` in Ornith 1.5 identifies a model release. It matters when pairing language and vision weights.
- **Repository revision.** A revision identifies a particular state of the files. A publisher can replace a file while keeping its name. For Qwen4, one such update changed the prediction layer.
- **Quantization variant.** Two variants from the same revision can trade memory for precision in different ways.
- **Runtime version.** The engine has its own releases. A newer weight format may require changes in the engine.

The model guides use [`hf download`](https://huggingface.co/docs/huggingface_hub/guides/cli) with explicit filenames. `uvx --from huggingface-hub` runs the CLI supplied by that Python package. [`--revision`](https://huggingface.co/docs/huggingface_hub/guides/download) picks the published snapshot. `--local-dir` chooses where to put it. Subdirectories such as `MTP/` remain part of the path.

After downloading, compare the **SHA-256** digest of each file with the expected one. A matching digest tells you that the bytes match the reference. You still need to choose the right reference for your model and engine.

## Why are only 3 billion of the 35 billion parameters active?

A parameter is a learned number. A **tensor** groups numbers into an array, such as a matrix with 2,048 rows. Its **shape** gives the lengths of its dimensions. Its **data type** tells a program how to interpret the stored values.

In a [mixture of experts](https://huggingface.co/blog/moe) model, abbreviated **MoE**, some layers contain several alternative networks called experts. A router inside the model selects a subset for each token. Different tokens can take different routes.

Imagine the next tokens in a Python expression and in a paragraph of prose. They might use different experts. The engine still needs access to both sets of weights. **Budget storage for the whole model.** The active parameter count helps explain the amount of computation per token. It cannot tell you the download size or guarantee a particular generation speed.

The router inside an MoE layer operates on tensors. A server router such as llama-swap chooses a whole model for a request. These are two different levels of routing.

## What are GGUF and Safetensors?

Both can store weights. Their contents and the way an engine uses them differ.

| Format | What you will find | Example in this guide |
|---|---|---|
| [GGUF](https://huggingface.co/docs/hub/en/gguf) | Named tensors and metadata. A language GGUF can include architecture settings, a tokenizer and a chat template. | Ornith language weights, the Qwen4 shards and their separate image projectors |
| [Safetensors](https://github.com/huggingface/safetensors#format) | Binary tensor values with a JSON header describing names, types, dimensions and byte offsets. Model settings often come in a separate `config.json`. | The original weights of the optional DFlash2 drafter |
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

For a first run, choose the exact variant supported by the instructions. Later you can compare other variants on the same questions. Check that the answers remain useful, that the target context fits and that generation is responsive.

## What else does a chat request need?

### Text, tokens and conversation history

The **chat template** lays out the system instructions, user messages, tool results and assistant replies. The **tokenizer** turns the resulting text into a sequence of integer IDs. The engine uses an **embedding table** to map IDs to vectors of numbers.

For Qwen4, another large table called **PLE** supplies information about token sequences to the layers. In this release it lives in the second shard. You still need that shard after creating the smaller runtime directories.

The **context window** limits how much input and generated text the model can handle in a request. The **KV cache** stores intermediate attention data so the engine can reuse work as the conversation grows. Context consumes memory in addition to the model weights. A model that starts with a short prompt may run out of memory when given a long file.

### Vision and the mmproj file

To read a screenshot, the model needs a compatible path from pixels to vectors. The **vision encoder** extracts features from patches of the image. A **projector** maps those features to vectors the language model can read. In these two releases the `mmproj` GGUF contains both components.

A text token starts as an ID. An image token arrives as a vector. For the icon in the Qwen4 example the reader produces 16 vectors, each containing 2,048 values. Those image positions also occupy context. Matching dimensions alone do not guarantee compatibility. Use the projector released for your model.

### MTP and DFlash2

During ordinary generation the model chooses one token, then uses it to predict the next. **Speculative decoding** lets a smaller component propose several tokens that the main model can verify together.

- **MTP** stands for *multi-token prediction*. Qwen4 has a dedicated prediction layer. The Strata path in this guide loads its weights separately. Ornith includes its prediction weights in the language GGUF.
- **DFlash2** is a separately trained drafter. The [Qwen4 example](/localllm/setup/qwen4/#optional-experiment-with-dflash2) uses information from five layers of the main model to predict several positions in one block.

Drafting can save time when enough proposals are accepted. It also consumes memory and computation. Either model can generate text without speculative decoding. You can leave the optional DFlash2 download until you have a working baseline.

## Where the files go

The [build chapter](/localllm/setup/strata/#get-the-source) uses `~/strata` as the root of the checkout. The following tree shows the relevant directories for the three examples. Each model chapter creates its own directory, so you only need the one you plan to use.

```text
~/strata/
├── engine/                 Engine source code
├── build-cuda/             Programs built on this machine
│   ├── q4_lite/            Qwen4 build
│   ├── flash_next/         Ornith build
│   └── vision/bin/         Shared image reader
├── terminal/
│   ├── .venv/              Python environment
│   ├── tools/              Conversion and inspection tools
│   └── serve/              Model server
└── models/
    ├── nemochonk-nano-95b-a7b/
    ├── ornith-1.5-35b-a3b/
    └── qwen4-35b-a3b/
```

A fresh clone contains the source and tools. Compiling creates the build directories. Downloading and preparing the weights populates `models/`, which Strata excludes from Git. Keep that in mind before replacing a checkout. Cloning the repository again will not recover your model files.

To compare your own files with the [Ornith layout](/localllm/setup/ornith/#what-to-keep) or [Qwen4 layout](/localllm/setup/qwen4/#what-to-keep), run this after preparing a model. It lists files relative to the checkout and skips download caches.

```bash
cd ~/strata
find models -name .cache -prune -o -type f -print | sort
```

If a source file already exists elsewhere, set the corresponding input variable to that file. Keep the converted outputs in the model directory. Some inputs are also used at run time, so record their actual locations for the server configuration.

### The tokenizer files

Ornith and Qwen4 use the same export format. Ornith puts the files in `tokenizer/`. Qwen4 puts them in `pack/tokenizer/`. Keep each export with the model that produced it, even when two vocabularies have the same size.

| File | Purpose |
|---|---|
| `vocab.json` | Maps token strings to numeric IDs. |
| `merges.txt` | Lists the order in which the tokenizer joins smaller pieces. |
| `token_type.json` | Identifies the kind of each token, including control tokens. |
| `tokenizer.json` | Records the splitting rules, special IDs and vocabulary size for Strata. |
| `chat_template.jinja` | Formats messages and tool definitions the way this model expects. |

## Choose a download list

| To prepare | Get these files | What happens next |
|---|---|---|
| [Ornith with vision](/localllm/setup/ornith/) | Language GGUF and matching BF16 projector | Verify both, export the tokenizer and encode a PNG. |
| [Qwen4 with vision and MTP](/localllm/setup/qwen4/) | Both UD-Q4_K_XL shards, Q8_0 MTP and the F16 projector | Build the trunk and runtime files, keep shard 2 available and inspect the image embeddings. |
| Optional Qwen4 DFlash2 | The drafter's `model.safetensors` and `config.json` | Inspect the tensor header and prepare the separate draft pack. |
| [Mistral 5 Nano](/localllm/setup/nano/) | Four Safetensors shards, the index, `params.json` and `tekken.json` | Inspect the original checkpoint before conversion. |

You can start with any model chapter. Each uses its own weights.
