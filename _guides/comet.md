---
title: "Comet 60B from a single GGUF"
short: Comet 60B
description: "Check the Q4_K_M release and see how Strata reads the weights, tokenizer and chat template from one file."
date: 2026-12-23 10:30:00 +0100
step: 10
model: true
permalink: /localllm/setup/comet/
---

{% include chapter.html %}

[Multiverse Computing’s Comet 60B](https://huggingface.co/MultiverseComputingCAI/Comet_60B_A12B_BF16) is a compressed version of NVIDIA’s Nemotron 3.5 Super VL. The original model combines Mamba2, attention and mixture-of-experts layers. Multiverse reduced the parameter count from 124.5 billion to **61.1 billion**, with about **12.3 billion active per token**.

The aim was to reduce the memory needed for deployment while retaining reasoning and tool use. The publisher evaluated Comet at 262,144 tokens of context. Its original release accepts text, images and video.

The [Comet engine](https://github.com/dlaszlo/strata/tree/main/engine/src/comet) in the Strata fork reads the language weights directly. The [server adapter](https://github.com/dlaszlo/strata/blob/main/terminal/serve/comet_kind.py) reads the tokenizer and chat template from the same file.

This guide uses `build-cuda/q4_lite/strata-comet` from the [CUDA build](/localllm/setup/strata/#compile-only-what-you-need). Use one Bash shell for the steps below.

## Choose the file

This guide uses [Felladrin’s Q4_K_M release](https://huggingface.co/Felladrin/gguf-Q4_K_M-Comet-60B-A12B/tree/964b39f006a97d66aa7b43edb2d2577237672290). The publisher quantized a BF16 GGUF and kept the multi-token prediction (MTP) head in the file. The engine can use that head to propose additional tokens during generation.

> **Text only.** This Q4_K_M release omits the image encoder, and Strata’s Comet server currently rejects configurations that enable vision. Adding a separate image projector alone won’t enable image input. For tasks that involve screenshots, use a model with vision support such as [Ornith](/localllm/setup/ornith/).
{: .prompt-info }

## Download and verify the GGUF

Allow about 39.7 GiB for the file.

```bash
cd ~/strata
test -x build-cuda/q4_lite/strata-comet && echo "Comet engine found"
COMET_DIR="$PWD/models/comet-60b-a12b"
COMET_FILE="Comet-60B-A12B-Q4_K_M.gguf"
COMET_REPO="Felladrin/gguf-Q4_K_M-Comet-60B-A12B"
COMET_REV="964b39f006a97d66aa7b43edb2d2577237672290"

mkdir -p -- "$COMET_DIR"
uvx --from huggingface-hub hf download "$COMET_REPO" "$COMET_FILE" \
  --revision "$COMET_REV" --local-dir "$COMET_DIR"
```

Check the file against the SHA-256 digest published on the model card. This reads all 42,620,073,472 bytes.

```bash
printf '%s  %s\n' \
  94165975b1017ce0b0032d4c2be4f0ece94d429b53689e50c20cfeab27544081 \
  "$COMET_DIR/$COMET_FILE" | sha256sum -c -
```

Expect one line ending in `OK`.

## How the engine reads this GGUF

The file reports **89 blocks**. Blocks 0 through 87 form the main network. Block 88 contains the additional prediction layer. You can leave that block in the GGUF because the Comet engine knows where to find it.

The router selects 22 of 256 routed experts per token in each mixture-of-experts layer. The GGUF advertises a context length of 1,048,576 tokens, while the [Comet server adapter](https://github.com/dlaszlo/strata/blob/main/terminal/serve/comet_kind.py) accepts up to 262,144. Use the server limit when configuring Strata. Available memory can impose a lower practical limit.

The [server adapter](https://github.com/dlaszlo/strata/blob/main/terminal/serve/comet_kind.py) reads the `pixtral` tokenizer and chat template directly from this GGUF.

## What to keep

```text
~/strata/models/comet-60b-a12b/
└── Comet-60B-A12B-Q4_K_M.gguf
```

Pass this GGUF to `strata-comet` with `--model`. Keep the license and model documentation alongside it.

## Start the server

Continue with the [server configuration for Comet](/localllm/setup/server/comet/).
