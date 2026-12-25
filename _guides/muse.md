---
title: "Muse Glimmer 1.5 with three GGUF files"
short: Muse Glimmer 1.5
description: "Check the language model, DFlash2 assistant and vision projector from the same ggml-org release."
date: 2026-12-23 14:50:00 +0100
step: 12
model: true
permalink: /localllm/setup/muse/
---

{% include chapter.html %}

[Meta’s Muse Glimmer 1.5 30B](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B) is a dense transformer designed for local coding assistants and multi-step tasks with tools. Meta reports about **29.6 billion parameters** including the vision encoder. The language model uses the same feed-forward network for every token in a given layer, unlike the expert selection in [Ornith](/localllm/setup/ornith/).

The original model accepts text, images and video. For a coding assistant, a useful application is comparing a screenshot with a UI specification. This guide covers text and still images. [Meta’s release notes](https://research.meta.ai/blog/muse-glimmer-1-5) describe the model and its companion draft model.

Use the [ggml-org files](https://huggingface.co/ggml-org/Muse-Glimmer-1.5-30B-GGUF) with `build-cuda/q4_lite/strata-glimmer` from the [CUDA build](/localllm/setup/strata/#compile-only-what-you-need). Use one Bash shell for the steps below.

## Choose the files

| Filename prefix | Size | What the file does |
|---|---:|---|
| `Muse-Glimmer` | 17.92 GiB | The Q4_K_M language model generates the answer. This release keeps attention weights, token embeddings and output weights in Q8_0. |
| `dflash-` | 1.47 GiB | The optional Q4_0 assistant proposes several tokens for the language model to verify. |
| `mmproj-` | 1.91 GiB | The Q8_0 vision weights turn image patches into vectors for the language model. Use the 1.5 projector because the earlier release encoded image positions differently. |

Allow at least 22 GiB of disk space. The language weights alone exceed 16 GiB of VRAM.

## Download the three files

```bash
cd ~/strata
MUSE_ENGINE="$PWD/build-cuda/q4_lite/strata-glimmer"
MUSE_DIR="$PWD/models/muse-glimmer-1.5-30b"
MUSE_FILE="Muse-Glimmer-1.5-30B-Q4_K_M.gguf"
MUSE_DRAFT="dflash-Muse-Glimmer-1.5-30B-Q4_0.gguf"
MUSE_VISION="mmproj-Muse-Glimmer-1.5-30B-Q8_0.gguf"
test -x "$MUSE_ENGINE" && echo "Found strata-glimmer"
```

Review the publisher’s license and usage policy before downloading.

```bash
mkdir -p -- "$MUSE_DIR"
uvx --from huggingface-hub hf download ggml-org/Muse-Glimmer-1.5-30B-GGUF \
  "$MUSE_FILE" "$MUSE_DRAFT" "$MUSE_VISION" \
  --revision 4d7120d7c9272fb8b6a99856c30d1a551dcbc2aa --local-dir "$MUSE_DIR"
```

## Verify the downloads

The [Strata catalog](https://github.com/dlaszlo/strata/blob/main/terminal/strata_control/glimmer_family.py) selects a Q4_K draft by default. This example uses a Q4_0 draft. The catalog also lists a Q8_0 projector with the same filename and size as this one but a different digest. Use checksums for the distribution you actually downloaded.

```bash
(cd "$MUSE_DIR" && sha256sum -c - <<'SUMS'
46f1b94507d91fe7ffe943504e99e6c82dd763ba7cb380de85d9f6cbca16719a  Muse-Glimmer-1.5-30B-Q4_K_M.gguf
ade49be1cfe1eb9c697431ebd0c86533529207ce19bebc8b98d1ecabe755611a  dflash-Muse-Glimmer-1.5-30B-Q4_0.gguf
c4710bf65bd1434e801932207a8912944b0b00153c748949fd76b266f7e5eb48  mmproj-Muse-Glimmer-1.5-30B-Q8_0.gguf
SUMS
)
```

Expect three `OK` lines.

## Inspect the language model

```bash
"$MUSE_ENGINE" --info "$MUSE_DIR/$MUSE_FILE" --kv
```

In this command, `--kv` adds a breakdown of the tensors by storage type. This is how to check which precisions a file labelled `Q4_K_M` actually contains. The command reads metadata without loading the weights onto a GPU.

For this release, the engine reports 52 layers, a hidden width of 6,656 and a vocabulary of 202,048 tokens. The file declares a context length of 1,048,576 tokens. Whether a particular machine can run that context depends on the engine settings and available memory.

| Storage type | Tensors | Payload |
|---|---:|---:|
| F32 | 313 | 0.01 GiB |
| Q8_0 | 262 | 7.05 GiB |
| Q4_K | 156 | 10.86 GiB |

The `key_qtypes` line identifies the token embedding and output matrices as Q8_0. In the first layer, the attention projections also use Q8_0, while the three feed-forward matrices use Q4_K. The engine reports 17.91 GiB of tensor data across 731 tensors. The complete GGUF includes metadata and alignment padding as well.

## Export the tokenizer

The server needs the vocabulary, merge rules and chat template from the language GGUF. The engine creates the output directory if needed. If it finds an existing `vocab.json`, it skips the entire export. Use a fresh directory when switching releases.

```bash
MUSE_TOK="$MUSE_DIR/tokenizer"
"$MUSE_ENGINE" --export-tokenizer "$MUSE_DIR/$MUSE_FILE" "$MUSE_TOK"
ls -lh "$MUSE_TOK"
```

The exported `tokenizer.json` reports a vocabulary of 202,048 entries, 439,802 merges and special token IDs 200000 (beginning of sequence) and 200001 (end of sequence). The `llama4` pre-tokenizer name identifies the text splitting rules.

## Check the draft and projector headers

```bash
"$MUSE_ENGINE" --info "$MUSE_DIR/$MUSE_DRAFT" --kv
"$MUSE_ENGINE" --info "$MUSE_DIR/$MUSE_VISION" --kv
```

The draft reports `arch=dflash`, five layers and 81 tensors. Its vocabulary size and hidden width match the language model. The projector reports `arch=clip` and 810 tensors. The language-specific fields such as `vocab` and `ctx` appear as zero for this file.

## Image encoding

For the 128 × 128 test icon, [Muse’s CPU reader](https://github.com/dlaszlo/strata/blob/main/engine/src/glimmer/glimmer_vision.hpp) resizes the image to 224 × 224 pixels. Patches of 14 × 14 pixels form a 16 × 16 grid. Merging each 2 × 2 group leaves 64 image vectors, each with 6,656 values. The [server test](/localllm/setup/server/muse/#verify-the-loaded-model) sends the icon through the same projector.

## What to keep

```text
~/strata/models/muse-glimmer-1.5-30b/
├── Muse-Glimmer-1.5-30B-Q4_K_M.gguf
├── dflash-Muse-Glimmer-1.5-30B-Q4_0.gguf
├── mmproj-Muse-Glimmer-1.5-30B-Q8_0.gguf
└── tokenizer/
    ├── chat_template.jinja
    ├── merges.txt
    ├── token_type.json
    ├── tokenizer.json
    └── vocab.json
```

The engine uses `--model` for the language weights, `--draft` for speculative decoding and `--mmproj` for images. The server uses the exported `tokenizer/` directory.

## Start the server

Continue with the [server configuration for Muse Glimmer](/localllm/setup/server/muse/).
