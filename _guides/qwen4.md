---
title: "Qwen4 with vision, one file at a time"
description: "Turn two GGUF shards into a 40-layer model for Strata. See where the 41st layer goes, prepare MTP and check the image reader."
date: 2026-12-22 17:00:00 +0100
step: 6
model: true
short: Qwen4
permalink: /localllm/setup/qwen4/
---

{% include chapter.html %}

[Qwen4-35B-A3B](https://huggingface.co/Qwen/Qwen4-35B-A3B) is a vision-capable mixture-of-experts model from Alibaba’s Qwen team. The team highlights multi-step tasks and frontend development, where an agent can use both source code and screenshots. The published model supports a context of up to 1,048,576 tokens.

The **35 billion parameters** in the name refer to the language model, with about **3 billion active per token**. Qwen lists another 20 billion for a lookup table of short token sequences and 2 billion for multi-token prediction. Those extra components explain why this installation keeps several files.

Strata runs the first 40 layers as the main model and loads the prediction layer separately. The second GGUF shard contains the lookup table and stays in use after conversion.

## Choose the files for your server

Both profiles share the language weights, tokenizer and CPU image reader.

| Server profile | Steps to complete |
|---|---|
| [One GPU with MTP](/localllm/setup/server/qwen4/#one-gpu) | Download the four Unsloth files, build the trunk, pack and MTP directory, and keep the F16 projector. |
| [Two GPUs with DFlash2](/localllm/setup/server/qwen4/#two-gpus) | Complete the same steps, then [download and pack OceanZ DFlash2](#prepare-the-oceanz-dflash2-pack). |

## Follow the files

This walkthrough uses **Qwen4-35B-A3B, UD-Q4_K_XL** from [Unsloth](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF). It covers the GGUF route through Strata. Start with [the build guide](/localllm/setup/strata/) and keep the same Bash shell open.

```bash
cd ~/strata
./build-cuda/q4_lite/strata --geometry
test -x build-cuda/vision/bin/strata-vision && echo 'Reader found'
terminal/.venv/bin/python --version
```

Look for `q4_lite`. This geometry expects the 40-layer main model, also called the *trunk*. The table shows how each download becomes a runtime input.

| Input | What happens to it | Runtime dependency |
|---|---|---|
| GGUF part 1, 24.72 GB | Split some combined tensors and extract the trunk | `trunk40.gguf` and its `pack/` |
| GGUF part 2, 11.52 GB | Keep the embedding table as supplied | The original second file |
| Q8_0 MTP, 2.01 GB | Arrange the prediction weights for Strata | `mtp-rt/` when using MTP |
| F16 mmproj, 0.90 GB | Use the matching vision weights directly | The projector GGUF and `strata-vision` |
| OceanZ `model.safetensors` and `config.json`, 0.79 GB | Pack the separate DFlash2 model for the two-GPU profile | `dflash2.pack` and the draft vocabulary supplied by Strata |

A **shard** is one part of a larger model distribution. Here the two shards contain different things. Part 2 holds `per_layer_token_embd.weight`, a large lookup table used to feed information about token sequences into the layers. Strata calls this PLE. `IQ4_NL` describes the way this table stores its numbers. If you see both `shard2` and `IQ4_NL` in [the file list](https://github.com/dlaszlo/strata/blob/main/terminal/strata_control/qwen4_family.py), compare their filenames and digests. They identify the same bytes in this build.

## Plan the disk space

Allow 70 GiB for the four downloads and their converted files, including about 25 GiB for conversion outputs. Add 1.2 GiB for OceanZ DFlash2.

```bash
QWEN_PREP="$PWD/models/qwen4-35b-a3b"
mkdir -p -- "$QWEN_PREP"
df -h "$QWEN_PREP"
BASE=Qwen4-35B-A3B-UD-Q4_K_XL
ONE="UD-Q4_K_XL/$BASE-00001-of-00002.gguf"
TWO="UD-Q4_K_XL/$BASE-00002-of-00002.gguf"
MTP_NAME=MTP/mtp-Qwen4-35B-A3B-Q8_0.gguf
```

`QWEN_PREP` holds the model and the converted files. `ONE` and `TWO` are relative filenames including the quantization subdirectory. `MTP_NAME` includes the subdirectory for the prediction weights.

### Download the four files

The command selects the revision in Strata’s Qwen4 file list and preserves the subdirectories. If you already have `mmproj-BF16.gguf` from Strata’s installer, omit `mmproj-F16.gguf` from the download and set `QWEN_VISION` to the BF16 file in the next step.

```bash
uvx --from huggingface-hub hf download unsloth/Qwen4-35B-A3B-GGUF \
  "$ONE" "$TWO" "$MTP_NAME" mmproj-F16.gguf \
  --revision 252c8a4e6592fd0e6e9a603f0230eb55eddcbe5c \
  --local-dir "${QWEN_PREP:?Set the download directory}"
```

The reference image test uses [Unsloth's F16 projector](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/blob/252c8a4e6592fd0e6e9a603f0230eb55eddcbe5c/mmproj-F16.gguf).

### Verify all four inputs

```bash
QWEN_SRC="$QWEN_PREP/$ONE"
QWEN_PLE="$QWEN_PREP/$TWO"
QWEN_MTP_SRC="$QWEN_PREP/$MTP_NAME"
QWEN_VISION="$QWEN_PREP/mmproj-F16.gguf"
stat -c '%s %n' "$QWEN_SRC" "$QWEN_PLE" "$QWEN_MTP_SRC" "$QWEN_VISION"
```

The check accepts both published revisions of the first shard and selects the projector digest by filename.

```bash
(
  set -eu
  first=$(sha256sum -- "$QWEN_SRC")
  case "${first%% *}" in
    df7f699db92f4950ec820c89925eb40d912ea6a4c3f0388610b37ffe8a9421e6)
      echo 'Shard 1 OK (updated MTP)' ;;
    c70ce391c1a6bb464837e52c5c5648292cb48b7ab38fb01b2238ed0676b97cb8)
      echo 'Shard 1 OK (earlier MTP)' ;;
    *) echo 'Unknown first shard' >&2; exit 1 ;;
  esac
  case "${QWEN_VISION##*/}" in
    mmproj-F16.gguf)  proj=3805de49141d2695d7d399ec67766b9f9d9b5f7b00050c1f3e78b3793be77ac6 ;;
    mmproj-BF16.gguf) proj=db3ccef727493272bd338ca87a3e186caaf5fe442118de1c561f7e07ac15a70e ;;
    *) echo 'Check the projector filename' >&2; exit 1 ;;
  esac

  printf '%s  %s\n' \
    419b93856e79a6f2338160d98d3b6b75042c57786af92c3010405b7b808dc4b4 "$QWEN_PLE" \
    09ee7bbed8eb6e8108c4d5eadbfb34f24e899a74ebae65a6675e7b0d660d7cf6 "$QWEN_MTP_SRC" \
    "$proj" "$QWEN_VISION" | sha256sum -c -
)
```

Stop if any check fails. Why accept two versions of shard 1? Unsloth updated `blk.40` under the same filename. The `GGUF_FILES_EARLIER` table records the previous checksum. Blocks 0 through 39 were unchanged, so both versions work for this trunk extraction. The prediction weights come from the separate, verified Q8_0 file.

## Extract the 40-layer trunk

A tensor is a named array of numbers. The published file stores several matrices together. For example, the first layer has a combined attention tensor with 12,288 output rows. Strata needs 8,192 of those rows as the query, key and value matrix and the other 4,096 as the gate.

The [splitter](https://github.com/dlaszlo/strata/blob/main/terminal/tools/qwen4_split_gguf.py) can copy whole rows because each quantization block stays within a row. It also separates beta from alpha and the down projection from the injection weights. Here the quantized values survive byte for byte.

```bash
QWEN_TRUNK="${QWEN_PREP:?Set QWEN_PREP}/trunk40.gguf"
test -e "$QWEN_TRUNK" ||
  terminal/.venv/bin/python terminal/tools/qwen4_split_gguf.py \
    --gguf "${QWEN_SRC:?Set QWEN_SRC}" --out "$QWEN_TRUNK"

stat -c '%s %n' "$QWEN_TRUNK"
```

The reference output was 24,125,226,112 bytes. The last line read `1021 tensors, trunk 40 (+1 MTP left out), 320 splits`.

- The source had 911 tensors. The prediction block accounts for 30 of them.
- Splitting 140 combined tensors produced 280 separate ones. That gives `911 − 30 − 140 + 280 = 1,021`.
- The printed `320 splits` counts possible outputs in the rule table. Four rules per layer, two outputs per rule, 40 layers. Twenty rules had no matching input in this particular file.

The splitter adjusts the layer count and trims the per-layer metadata. It leaves out the PLE table. Keep the original second shard for [the engine's PLE loader](https://github.com/dlaszlo/strata/blob/main/engine/src/kernels/ngram.cpp).

The second shard contains a single IQ4_NL tensor, `per_layer_token_embd.weight`.

## Make the runtime pack

The trunk is still a GGUF. The engine also needs an index telling it where to find weights, some arrays in a directly usable representation and a tokenizer for the server. [The packer](https://github.com/dlaszlo/strata/blob/main/terminal/tools/iq_pack.py) creates these alongside the trunk.

```bash
QWEN_PACK="${QWEN_PREP:?Set QWEN_PREP}/pack"
mkdir -- "$QWEN_PACK" &&
  terminal/.venv/bin/python terminal/tools/iq_pack.py \
    --gguf "${QWEN_TRUNK:?Set QWEN_TRUNK}" \
    --out "$QWEN_PACK" --compat-bf16 &&
  sed -i 's|^  "source": ".*/trunk40\.gguf",$|  "source": "../trunk40.gguf",|' \
    "$QWEN_PACK/compat-bf16.json"
grep '"source"' "$QWEN_PACK/compat-bf16.json"
du -sh "$QWEN_PACK"
```

`mkdir` without `-p` stops the conversion if the destination already exists. The final edit makes the recorded source relative to the pack, so the model directory can move as a unit. Check for `../trunk40.gguf`.

The pack took about 782 MiB.

| Reported result | How to read it |
|---|---|
| 901 indexed tensors | 120 routed expert arrays stay in the GGUF, three per layer. |
| 252 served natively | Strata reads these directly. The other 649 go into `dense.bin`. |
| 382 conversions | 80 F32 tensors converted exactly here. Another 302 Q8_0 tensors rounded when converted to BF16. |
| 302 compatibility tensors | These are the same 302 rounded tensors, counted once more in the compatibility summary. |
| 248,320 vocabulary entries | The server can use `pack/tokenizer/` to turn text into IDs and back. |

This is where numerical values can change. `--compat-bf16` prepares selected weights for the BF16 path. The largest reported absolute weight difference was 0.00781. That number alone says nothing about answer quality.

## Prepare the prediction block

The separate Q8_0 file supplies the multi-token prediction (MTP) layer omitted from the trunk. It proposes tokens for the main model to verify.

The [MTP converter](https://github.com/dlaszlo/strata/blob/main/terminal/tools/mtp_qwen4_rt.py) splits the input projection into pieces for the incoming token and the main model's internal state. It groups each expert's gate, up and down matrices together. `--experts q8_0` preserves the expert weights in this source format. `--strip-unused-embd` omits the token embedding and output weights that the engine borrows from the main model.

```bash
QWEN_MTP="${QWEN_PREP:?Set QWEN_PREP}/mtp-rt"
mkdir -- "$QWEN_MTP" &&
  terminal/.venv/bin/python terminal/tools/mtp_qwen4_rt.py \
    --gguf "${QWEN_MTP_SRC:?Set QWEN_MTP_SRC}" \
    --out "$QWEN_MTP" --strip-unused-embd --experts q8_0
```

The reference `dense.bin` held 26 tensors in 67,713,024 bytes. The 256 experts took 3,342,336 bytes each, giving an `experts.bin` of 855,638,016 bytes. The two text files describe the layout. Use these checksums to verify the four outputs of this conversion.

```bash
(
  cd -- "${QWEN_MTP:?Set QWEN_MTP}" || exit 1
  sha256sum -c - <<'SHA256'
3f14388cb204faea8d596a80fa262848785a3303a4ab0e06ba966e82690abf57  dense.bin
9d475b858ef422d4ebd37bd5e554b736e37c24d067e301d1ea1a0d31492e8be5  dense.txt
ce12b1ecc17ca63297eaa2c10a1a64da1393767c07b9e0d59899ddf6638ed512  experts.bin
8765f26a2b1733859fac05904299c432a715c48b655ab78bb5e796bd071cb253  experts.txt
SHA256
)
```

## See what the image reader sends to Qwen4

For the two-GPU profile, [prepare DFlash2](#prepare-the-oceanz-dflash2-pack) next. For one GPU, go to [What to keep](#what-to-keep). The following example is for inspecting the image vectors directly.

The [Strata image reader](https://github.com/dlaszlo/strata/blob/main/terminal/tools/vision/strata_vision.cpp) can write the projected image vectors to a file for inspection.

The `mmproj` file contains both the **vision encoder**, which extracts features from patches of pixels, and the **projector**, which turns those features into vectors the language model can use. Neither the trunk splitter nor the MTP converter touches these weights.

### Start the reader in Bash

Run this from the Strata source root. The test writes `build-cuda/qwen4-icon-test.sve`. If a file you want to keep already has that name, choose a fresh name and use it throughout the example.

```bash
./build-cuda/vision/bin/strata-vision \
  --mmproj "${QWEN_VISION:?Set QWEN_VISION in the input verification step}" \
  --threads 4 \
  --max-tokens 300
```

`--mmproj` selects the vision weights. The reader uses four CPU threads. `--max-tokens 300` sets an upper limit on the image tokens. The actual count depends on the image and the reader settings.

Here is the output from a run with the F16 file.

```text
strata-vision: own tower (qwen3vl_merger, 27 layers, width 1152) loaded in 0.5 s, on the CPU, 4 threads
READY 2048 own
```

Why are there two widths? The 27-layer encoder works with an internal width of **1,152**. The projector produces **2,048** values at each image position. That's the width Qwen4 expects. `qwen3vl_merger` identifies the vision architecture, and `own` means Strata is using its own implementation.

**Leave the reader running** at the `READY` prompt.

### Encode the icon

Type this line directly into the waiting reader. The first path is the PNG that ships with Strata. The second is where `ENC` will write the result.

```text
ENC app/desktop/src-tauri/icons/128x128.png build-cuda/qwen4-icon-test.sve
```

The reader replied with one line.

```text
OK 16 4 4 213
```

| Field | Meaning |
|---|---|
| `OK` | The reader encoded the image successfully. |
| `16` | It produced 16 image tokens, well below the limit of 300. |
| `4 4` | The output grid has four columns and four rows. |
| `213` | Encoding took 213 milliseconds in this run. |

The initial 0.5 seconds were spent loading the reader. The 213 milliseconds were spent processing one image. Both timings will vary. The reader stays open so you can encode more images without loading the weights again.

Type the following command to return to Bash.

```text
QUIT
```

### Predict the file size

Each image token is represented by a vector of 2,048 numbers. Although the vision **weights** use F16, the reader writes the **output** as 32-bit floating-point numbers. Each one occupies four bytes.

```text
16 image tokens × 2,048 values × 4 bytes = 131,072 bytes
                             SVE1 header =      20 bytes
                                   Total = 131,092 bytes
```

Check the size in Bash. The size column should read `131092` for this example.

```bash
ls -l build-cuda/qwen4-icon-test.sve
```

The [SVE1 header](https://github.com/dlaszlo/strata/blob/main/terminal/tools/vision/own/own_reader.h) starts with four bytes spelling `SVE1`, followed by four 32-bit integers. They give the token count, grid width, grid height and embedding dimension, in that order. That accounts for all 20 bytes.

### Inspect the embeddings with NumPy

Run the whole block in Bash, including the final `PY` line. It uses NumPy from the Python environment created in the build guide.

```bash
terminal/.venv/bin/python - <<'PY'
import numpy as np

with open("build-cuda/qwen4-icon-test.sve", "rb") as f:
    magic = f.read(4)
    tokens, width, height, dim = np.fromfile(f, dtype="<i4", count=4)
    data = np.fromfile(f, dtype="<f4").reshape(tokens, dim)

print("Format:", magic)
print("Image tokens:", tokens)
print("Grid:", width, "x", height)
print("Embedding dimension:", dim)
print("Matrix shape:", data.shape)
print("First token, first 10 values:", data[0, :10])
print("Minimum:", data.min())
print("Maximum:", data.max())
print("All finite:", np.isfinite(data).all())

assert magic == b"SVE1"
assert tokens == width * height > 0 and dim == 2048
assert np.isfinite(data).all() and np.any(data)
PY
```

The `<` in `<i4` and `<f4` means little-endian byte order. After the four-byte signature, the first `np.fromfile` call decodes four integers. The second reads the remaining four-byte floats. `reshape` arranges them into a matrix with one row per image token. `data[0, :10]` selects the first ten values in the first row.

Here is the output for the icon with the F16 weights.

```text
Format: b'SVE1'
Image tokens: 16
Grid: 4 x 4
Embedding dimension: 2048
Matrix shape: (16, 2048)
First token, first 10 values: [-0.04945463  0.08303107  0.14001994 -0.00189436 -0.02837117  0.19768251
  0.01110207 -0.04013813  0.15785939 -0.1466684 ]
Minimum: -0.64461875
Maximum: 0.68525696
All finite: True
```

Each row is an **embedding**. The 2,048 values together describe visual features at one grid position. You generally can't label an individual value as “red” or “round.” The rows follow the grid from left to right, then top to bottom. Row 0 corresponds to the top left, and row 4 starts the next grid row.

`All finite: True` means none of the 32,768 values was `NaN` or infinity. The final checks also catch a bad format marker, inconsistent dimensions and an all-zero matrix. Compare the shape and those checks first. The exact values and their range can vary with the weights and numerical implementation.

Remove the test file when you finish inspecting it.

```bash
rm -- build-cuda/qwen4-icon-test.sve
```

<span id="optional-experiment-with-dflash2"></span>

## Prepare the OceanZ DFlash2 pack

The [two-GPU server profile](/localllm/setup/server/qwen4/#two-gpus) uses this pack. For the single-GPU MTP profile, skip to [What to keep](#what-to-keep). If you are adding DFlash2 to an existing MTP installation, start here. You can reuse the trunk, pack, tokenizer and image projector.

### Why prepare another drafter if you already have MTP?

Suppose a model is completing a familiar line of code. It may be easy to predict several tokens ahead. In **speculative decoding**, a small model proposes a continuation and the main model checks several positions in one pass. If enough proposals survive verification, the time saved can outweigh the cost of drafting. When the main model rejects a proposal, the rest of that proposed continuation is discarded.

| | MTP in this guide | OceanZ DFlash2 |
|---|---|---|
| What makes the proposals? | Qwen4's own prediction layer | A separately trained five-layer model |
| How does it propose a sequence? | One step at a time | Several positions in a block |
| Published weights | Q8_0 GGUF | BF16 Safetensors |
| What does Strata load? | The `mtp-rt/` directory | A `.pack` file |

The [OceanZ model card](https://huggingface.co/OceanZ/Qwen4-35B-A3B-DFlash2) reports results for an FP8 target. Those figures don't tell you how fast the UD-Q4_K_XL build in this guide will be.

### Download the weights and configuration

Run the following from the Strata checkout. `config.json` describes how the drafter works. `model.safetensors` contains the learned weights. Use the two files from the same revision.

```bash
cd ~/strata
QWEN_PREP="$PWD/models/qwen4-35b-a3b"
QWEN_DRAFT_SRC="$QWEN_PREP/draft"
mkdir -p -- "$QWEN_DRAFT_SRC"
uvx --from huggingface-hub hf download OceanZ/Qwen4-35B-A3B-DFlash2 \
  model.safetensors config.json --revision bea668255ea067f610a8a9325f9b6b2b7e9e2f24 \
  --local-dir "$QWEN_DRAFT_SRC"
```

Verify both draft inputs. Both lines should end in `OK`.

```bash
(
  cd -- "${QWEN_DRAFT_SRC:?Set QWEN_DRAFT_SRC}" || exit 1
  sha256sum -c - <<'SHA256'
6e9dabea1616ab79cf83247374582824651f59f4979ecfc52c9a0d25ad035790  model.safetensors
f2a94735b534371d468527c3a04025b562f404b97839df483481de7925bc667d  config.json
SHA256
)
```

### Read the configuration

```bash
cat "$QWEN_DRAFT_SRC/config.json"
```

Start with the fields that explain how the small model connects to Qwen4.

| Field | Value | What it controls |
|---|---:|---|
| `hidden_size` | 2,048 | Width of the drafter's internal representation |
| `vocab_size` | 248,320 | Size of the vocabulary shared with Qwen4 |
| `num_hidden_layers` | 5 | Number of layers in the drafter |
| `num_attention_heads` | 16 | Number of query heads in each attention layer |
| `sliding_window` | 2,048 | Local attention window in the drafter, measured in tokens |
| `block_size` | 8 | One known token and up to seven new proposals |
| `torch_dtype` | `bfloat16` | Expected representation of the source weights |

The two occurrences of 2,048 describe different things. One counts numbers in a vector. The other counts positions in the sequence. The drafter's sliding window does not set the main model's context limit.

Inside `dflash_config`, look for `target_layer_ids`. The five numbers identify **where the drafter gets information from the 40-layer main model**. The setting `aux_hidden_state: block_input` says to take the vectors entering those blocks. The indices start at zero.

```text
Qwen4 block inputs for a token

  [19]     [23]     [27]     [31]     [35]
    |        |        |        |        |
    +--------+--------+--------+--------+
                      |
           5 × 2,048 = 10,240 values
                      |
                  fc.weight
                      |
              2,048 values
                      |
                DFlash2 draft
                      |
          Qwen4 checks the proposals
```

An eight-position block can look like this before drafting. Each mask marks a position to fill.

```text
[known] [mask] [mask] [mask] [mask] [mask] [mask] [mask]
```

That leaves seven proposal positions. Strata can use a shorter window, and the main model may accept only part of a draft. Eight positions do not imply an eightfold speedup.

### Inside the draft weights

The [Safetensors header](https://github.com/huggingface/safetensors#format) lists 81 BF16 tensors. Three of them explain how the drafter uses the main model’s hidden states and vocabulary.

```text
fc.weight BF16 [2048, 10240]
candidate_selector.predecessor_codebook BF16 [248320, 256]
candidate_selector.successor_codebook BF16 [248320, 256]
```

The shape of `fc.weight` explains the numbers in the diagram. It maps the five joined vectors of total width 10,240 back to 2,048 values. Each of the two selector tables has a 256-value row for every vocabulary entry. Together they account for 127,139,840 values, nearly a third of the entire file.

### What changes in the Strata pack?

The [DFlash2 packer](https://github.com/dlaszlo/strata/blob/main/terminal/tools/dflash2_pack.py) combines the configuration and weights into a single file with a `DF2P` signature. The engine can read the settings, find each tensor in the index and load its bytes in the layout expected by the kernels.

The `--q4_0` option treats three groups differently.

| Tensors | Stored as | Why |
|---|---|---|
| 47 projection and other weight matrices | Q4_0 | Four-bit weights with a scale per block reduce the data moved for matrix multiplication. |
| 32 normalization tensors and convolution base kernels | F32 | The packer expands these small arrays to the format used in the calculations. |
| 2 selector tables | BF16 | Keeping the original rows preserves the values used to select token candidates. |

The optional `--q4_0-selector` switch can save about 174 MiB more by quantizing those tables too. The packer warns that this can reduce the fraction of proposals the main model accepts.

Write the pack beside the other Qwen4 files. The command skips an existing output.

```bash
QWEN_DRAFT_PACK="${QWEN_PREP:?Set QWEN_PREP}/dflash2.pack"
test -e "$QWEN_DRAFT_PACK" ||
  terminal/.venv/bin/python terminal/tools/dflash2_pack.py \
    "$QWEN_DRAFT_SRC/model.safetensors" "$QWEN_DRAFT_SRC/config.json" \
    "$QWEN_DRAFT_PACK" --q4_0
```

The reference conversion produced **81 tensors in 405,419,008 bytes** (405.4 MB), down from 790.3 MB for the source weights. The two BF16 selector tables alone account for 254.3 MB. I compared both tables byte for byte with the original Safetensors file. This explains why quantizing the matrices to four bits still leaves about half of the original file size.

Keep the input checksums with your build notes. The packer's `source` label can say `RadixArk` because it selects that label from the model dimensions and layer indices. The input hashes identify the exact OceanZ release used here.

### Check the DFlash2 files

Strata supplies the draft vocabulary files in [`terminal/data/`](https://github.com/dlaszlo/strata/tree/main/terminal/data). They limit the set of tokens the drafter considers.

The two-GPU profile lets Strata choose the vocabulary at startup. The default is `draft_vocab.bin`. A Hungarian locale, for example, can select `draft_vocab_latin.bin`.

Check the Q4_0 pack’s signature, tensor count and size, then validate the vocabulary IDs.

```bash
cd ~/strata
PYTHONPATH=terminal terminal/.venv/bin/python -B - <<'PY'
from pathlib import Path
import struct
from strata_control import drafting

pack = Path("models/qwen4-35b-a3b/dflash2.pack")
with pack.open("rb") as f:
    magic, version, length = struct.unpack("<4sII", f.read(12))
    if magic != b"DF2P" or version != 1 or length > 1024 * 1024:
        raise SystemExit("Unexpected DFlash2 pack header")
    lines = f.read(length).decode("ascii").splitlines()
tensors = [line.split() for line in lines if line.startswith("t ")]
if len(tensors) != 81 or pack.stat().st_size != 405419008:
    raise SystemExit("Check the OceanZ revision and the --q4_0 conversion")
default = drafting.shipped_vocab()
selected, reason = drafting.auto_vocab({}, [], default, drafting.FORM_FILE, pack=pack)
for vocab in {default, selected}:
    if not drafting.vocab_ids_fit(vocab, 248320):
        raise SystemExit(f"Missing or invalid draft vocabulary: {vocab}")
print("DFlash2 pack OK, 81 tensors")
print(reason)
PY
```

The last line identifies the vocabulary selected for the current locale. The [server test](/localllm/setup/server/qwen4/#start-the-server) verifies that Strata selects DFlash2.

## What to keep

The layout below includes both drafters. The single-GPU profile needs neither `draft/` nor `dflash2.pack`.

```text
~/strata/models/qwen4-35b-a3b/
├── UD-Q4_K_XL/
│   ├── Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf
│   └── Qwen4-35B-A3B-UD-Q4_K_XL-00002-of-00002.gguf
├── MTP/
│   └── mtp-Qwen4-35B-A3B-Q8_0.gguf
├── mmproj-F16.gguf
├── trunk40.gguf
├── pack/
│   ├── index.txt
│   ├── dense.bin
│   ├── native_experts.txt
│   ├── compat-bf16.json
│   ├── conversions.json
│   └── tokenizer/
│       ├── chat_template.jinja
│       ├── merges.txt
│       ├── token_type.json
│       ├── tokenizer.json
│       └── vocab.json
├── mtp-rt/
│   ├── dense.bin
│   ├── dense.txt
│   ├── experts.bin
│   └── experts.txt
├── draft/
│   ├── config.json
│   └── model.safetensors
└── dflash2.pack
```

### Reading the generated files

- **`trunk40.gguf` and `pack/`** work together. `index.txt` describes the tensors. `dense.bin` holds the arrays prepared for the engine. `native_experts.txt` records where the expert weights remain in the trunk. Keep the [tokenizer files](/localllm/setup/model-files/#the-tokenizer-files) with this pack.
- **`compat-bf16.json` and `conversions.json`** record the BF16 compatibility conversions and the full conversion report, respectively. They help explain which values changed.
- **`mtp-rt/`** contains a second, different `dense.bin` for the prediction layer. Its `dense.txt` lists tensor types, shapes and byte offsets. `experts.bin` stores the prediction layer’s expert weights and `experts.txt` describes their layout.
- **`dflash2.pack`** contains the other drafter, including its configuration and weights. Once packed, it can run without reading the two files in `draft/`.

### Paths for the server profile

| Consumer | Required path or setting |
|---|---|
| Main engine | `build-cuda/q4_lite/strata` with `--pack` pointing to `pack/`. Both `--native` and `--native-dense-gguf` use `trunk40.gguf`. |
| Embedding table | `--ple-gguf` pointing to the second shard in `UD-Q4_K_XL/` |
| Expert cache | For `--expert-profile`, the checkout supplies `terminal/data/qwen4_strp_ranks.bin`. |
| MTP | `--mtp` pointing to `mtp-rt/` with `--spec 4 --spec-min-p 0.5` |
| DFlash2 (two-GPU example) | `dflash2.pack` for the Qwen4 drafter with the `block-input` tap. The [server’s drafting code](https://github.com/dlaszlo/strata/blob/main/terminal/strata_control/drafting.py) supplies the remaining engine options. |
| Text server | `pack/tokenizer/` |
| Images | Enable `--vision` and configure the server with `strata-vision` and this model's `QWEN_VISION` |

Keep the first shard, the original MTP GGUF and the files in `draft/` if you want to rebuild the conversion outputs.

### Final file check

This check covers the files shared by both profiles. If you chose BF16, replace `mmproj-F16.gguf` below with `mmproj-BF16.gguf`.

```bash
(
  set -eu
  cd ~/strata
  test -x build-cuda/q4_lite/strata ||
    { echo 'Missing executable: build-cuda/q4_lite/strata' >&2; exit 1; }
  test -x build-cuda/vision/bin/strata-vision ||
    { echo 'Missing executable: build-cuda/vision/bin/strata-vision' >&2; exit 1; }
  test -s terminal/data/qwen4_strp_ranks.bin ||
    { echo "Missing expert profile in terminal/data" >&2; exit 1; }
  cd models/qwen4-35b-a3b
  for file in \
    trunk40.gguf \
    UD-Q4_K_XL/Qwen4-35B-A3B-UD-Q4_K_XL-00002-of-00002.gguf \
    pack/{index.txt,dense.bin,native_experts.txt,compat-bf16.json,conversions.json} \
    pack/tokenizer/{chat_template.jinja,merges.txt,token_type.json,tokenizer.json,vocab.json} \
    mtp-rt/{dense.bin,dense.txt,experts.bin,experts.txt} \
    mmproj-F16.gguf; do
    if [ ! -s "$file" ]; then
      printf 'Missing or empty: %s/%s\n' "$PWD" "$file" >&2
      exit 1
    fi
  done
  echo 'Model files OK'
)
```

- **One GPU** — [Create `run.json` with MTP](/localllm/setup/server/qwen4/#one-gpu).
- **Two GPUs** — [Create `run-dual.json` with DFlash2](/localllm/setup/server/qwen4/#two-gpus).
