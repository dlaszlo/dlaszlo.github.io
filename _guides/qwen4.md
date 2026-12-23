---
title: "Qwen4 with vision, one file at a time"
description: "Turn two GGUF shards into a 40-layer model for Strata. See where the 41st layer goes, prepare MTP and check the image reader."
date: 2026-12-22 17:00:00 +0100
step: 5
model: true
short: Qwen4
permalink: /localllm/setup/qwen4/
image:
  path: /assets/img/qwen4.svg
  alt: "A matrix separating into groups of rows"
---

{% include chapter.html %}

Why would a converter remove a layer from a model you just downloaded? In Qwen4, the first 40 layers compute the main model’s predictions. Layer 41 helps predict further ahead. Strata loads those two parts separately.

The second GGUF shard also has a separate job. Keep it even after the conversion succeeds. The engine reads it every time you run this model.

## Follow the files

This walkthrough uses **Qwen4-35B-A3B, UD-Q4_K_XL** from [Unsloth](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF). It covers the GGUF route through Strata. Start with [the build guide](/localllm/setup/strata/), then run the commands below in one Bash shell from `~/strata`.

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

A **shard** is one part of a larger model distribution. Here the two shards contain different things. Part 2 holds `per_layer_token_embd.weight`, a large lookup table used to feed information about token sequences into the layers. Strata calls this PLE. `IQ4_NL` describes the way this table stores its numbers. If you see both `shard2` and `IQ4_NL` in [the file list](https://github.com/dlaszlo/strata/blob/main/terminal/strata_control/qwen4_family.py), compare their filenames and digests. They identify the same bytes in this build.

## Plan the disk space

Allow about 70 GiB for a fresh download plus the working set. The three conversions alone need about 25 GiB of new space. Start in the root of your Strata checkout. Create one directory for this model and check free space on its filesystem.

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

The Hugging Face command below selects the revision listed in Strata's Qwen4 file list. It keeps the repository's subdirectories. If you already have the files, set the four input variables in the next section to their actual locations and proceed to verification.

```bash
uvx --from huggingface-hub hf download unsloth/Qwen4-35B-A3B-GGUF \
  "$ONE" "$TWO" "$MTP_NAME" mmproj-F16.gguf \
  --revision 252c8a4e6592fd0e6e9a603f0230eb55eddcbe5c \
  --local-dir "${QWEN_PREP:?Set the download directory}"
```

The example uses [Unsloth's F16 projector](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/blob/252c8a4e6592fd0e6e9a603f0230eb55eddcbe5c/mmproj-F16.gguf) so you can follow the image test below with the same weights. Strata's installer normally downloads `mmproj-BF16.gguf`. Both formats use 16 bits per weight but allocate them differently between precision and exponent range. You only need one file.

### Verify all four inputs

```bash
QWEN_SRC="$QWEN_PREP/$ONE"
QWEN_PLE="$QWEN_PREP/$TWO"
QWEN_MTP_SRC="$QWEN_PREP/$MTP_NAME"
QWEN_VISION="$QWEN_PREP/mmproj-F16.gguf"
stat -c '%s %n' "$QWEN_SRC" "$QWEN_PLE" "$QWEN_MTP_SRC" "$QWEN_VISION"
```

Check all four digests before converting. The first shard has two known releases under one filename. If you already have the BF16 projector from this release, set `QWEN_VISION="$QWEN_PREP/mmproj-BF16.gguf"` before running the checks. The command selects its expected digest by filename.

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
if test -e "$QWEN_TRUNK"; then
  echo 'Inspect the existing trunk before replacing it.'
else
  terminal/.venv/bin/python terminal/tools/qwen4_split_gguf.py \
    --gguf "${QWEN_SRC:?Set QWEN_SRC}" --out "$QWEN_TRUNK"
fi
stat -c '%s %n' "$QWEN_TRUNK"
```

The reference output was 24,125,226,112 bytes. The last line read `1021 tensors, trunk 40 (+1 MTP left out), 320 splits`.

- The source had 911 tensors. The prediction block accounts for 30 of them.
- Splitting 140 combined tensors produced 280 separate ones. That gives `911 − 30 − 140 + 280 = 1,021`.
- The printed `320 splits` counts possible outputs in the rule table. Four rules per layer, two outputs per rule, 40 layers. Twenty rules had no matching input in this particular file.

The splitter adjusts the layer count and trims the per-layer metadata. It leaves out the PLE table. Keep the original second shard for [the engine's PLE loader](https://github.com/dlaszlo/strata/blob/main/engine/src/kernels/ngram.cpp).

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

The pack took about 782 MiB. Its log describes two different kinds of work.

| Reported result | How to read it |
|---|---|
| 901 indexed tensors | 120 routed expert arrays stay in the GGUF, three per layer. |
| 252 served natively | Strata reads these directly. The other 649 go into `dense.bin`. |
| 382 conversions | 80 F32 tensors converted exactly here. Another 302 Q8_0 tensors rounded when converted to BF16. |
| 302 compatibility tensors | These are the same 302 rounded tensors, counted once more in the compatibility summary. |
| 248,320 vocabulary entries | The server can use `pack/tokenizer/` to turn text into IDs and back. |

This is where numerical values can change. `--compat-bf16` prepares selected weights for the BF16 path. The largest reported absolute weight difference was 0.00781. That number alone says nothing about answer quality.

## Prepare the prediction block

Multi-token prediction (MTP) proposes additional tokens. The main model checks the proposals. The separate Q8_0 file supplies that prediction layer. You can run the main model with drafting disabled while you check the rest of the setup.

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

What does a 128 × 128 icon look like to a language model? You can inspect the numbers before starting Qwen4. The [Strata image reader](https://github.com/dlaszlo/strata/blob/main/terminal/tools/vision/strata_vision.cpp) can write them to a file.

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

**Leave the program running.** Once you see `READY`, the reader is waiting for a command. You can send it the same kind of request the server sends.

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

At this point the reader has encoded the image. Qwen4 has yet to answer a question about it. Once the server is running, try two images with different labels that appear only in the pixels. Ask for the labels in order, then swap the images. The answer should change with their order.

When you have finished inspecting the test file, remove it. The next image will produce its own embeddings.

```bash
rm -- build-cuda/qwen4-icon-test.sve
```

## Optional experiment with DFlash2

### Why prepare another drafter if you already have MTP?

Suppose a model is completing a familiar line of code. It may be easy to predict several tokens ahead. In **speculative decoding**, a small model proposes a continuation and the main model checks several positions in one pass. If enough proposals survive verification, the time saved can outweigh the cost of drafting. When the main model rejects a proposal, the rest of that proposed continuation is discarded.

Qwen4 can generate text without either drafter. Preparing both gives you a choice when configuring the engine.

| | MTP in this guide | OceanZ DFlash2 |
|---|---|---|
| What makes the proposals? | Qwen4's own prediction layer | A separately trained five-layer model |
| How does it propose a sequence? | One step at a time | Several positions in a block |
| Published weights | Q8_0 GGUF | BF16 Safetensors |
| What does Strata load? | The `mtp-rt/` directory | A `.pack` file |

The conversion below was checked against the OceanZ source files. Measuring acceptance and generation speed requires a separate run with the main model. The [OceanZ model card](https://huggingface.co/OceanZ/Qwen4-35B-A3B-DFlash2) reports results for an FP8 target. Those figures don't tell you how fast the UD-Q4_K_XL build in this guide will be.

### Download the weights and configuration

Run the following from the Strata checkout. `config.json` describes how the drafter works. `model.safetensors` contains the learned weights. Use the two files from the same revision.

```bash
QWEN_PREP="$PWD/models/qwen4-35b-a3b"
QWEN_DRAFT_SRC="$QWEN_PREP/draft"
uvx --from huggingface-hub hf download OceanZ/Qwen4-35B-A3B-DFlash2 \
  model.safetensors config.json --revision bea668255ea067f610a8a9325f9b6b2b7e9e2f24 \
  --local-dir "$QWEN_DRAFT_SRC"
```

If you already have both files, set `QWEN_DRAFT_SRC` to their directory and run just the checks. Both lines should end in `OK`.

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
ls -lh "$QWEN_DRAFT_SRC"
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

### Inspect a Safetensors file without loading the weights

The configuration says what to expect. The [Safetensors format](https://github.com/huggingface/safetensors#format) lets you check what the file actually contains. It starts with a length, followed by a JSON header and the binary tensor data.

```text
First 8 bytes     Length of the JSON header in bytes
Next N bytes      Names, data types, dimensions and byte offsets
Remaining bytes   Tensor values
```

Run the whole block from the Strata root. The `-` tells Python to read the program from standard input. The filename that follows it is available as `sys.argv[1]`. This inspection needs only the Python standard library.

```bash
terminal/.venv/bin/python - "$QWEN_DRAFT_SRC/model.safetensors" <<'PY'
import json
import struct
import sys
import math
from collections import Counter

with open(sys.argv[1], "rb") as f:
    size = struct.unpack("<Q", f.read(8))[0]
    header = json.loads(f.read(size))

header.pop("__metadata__", None)

print("Header size:", size, "bytes")
print("Tensors:", len(header))
print("Data types:", Counter(t["dtype"] for t in header.values()))
print("Parameters:", f"{sum(math.prod(t['shape']) for t in header.values()):,}")

print()
for name, tensor in header.items():
    print(name, tensor["dtype"], tensor["shape"])
PY
```

`<Q` reads an unsigned 64-bit integer in little-endian order. The second read takes exactly that many bytes. The file closes before the calculations begin. Removing the optional `__metadata__` entry keeps it out of the tensor count. Multiplying the dimensions of each tensor gives its number of values.

For this release, the four summary lines are followed by 81 tensor descriptions.

```text
Header size: 8752 bytes
Tensors: 81
Data types: Counter({'BF16': 81})
Parameters: 395,158,784
```

You can now predict the file size. Each BF16 value takes two bytes. Add the eight-byte length and the JSON header.

```text
395,158,784 × 2 + 8 + 8,752 = 790,326,328 bytes
```

```bash
stat -c '%s bytes' "$QWEN_DRAFT_SRC/model.safetensors"
```

The inspection read only 8,760 bytes to describe roughly 395 million parameters. Look for these three lines in the longer output.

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

For a first conversion, keep the selector tables in BF16. The optional `--q4_0-selector` switch can save about 174 MiB more by quantizing those tables too. The packer warns that this can reduce the fraction of proposals the main model accepts.

Write the new pack beside the other prepared Qwen4 files. This command leaves the source files intact and skips an existing output.

```bash
QWEN_DRAFT_PACK="${QWEN_PREP:?Set QWEN_PREP}/dflash2.pack"
if test -e "$QWEN_DRAFT_PACK"; then
  echo 'Inspect the existing DFlash2 pack before replacing it.'
else
  terminal/.venv/bin/python terminal/tools/dflash2_pack.py \
    "$QWEN_DRAFT_SRC/model.safetensors" "$QWEN_DRAFT_SRC/config.json" \
    "$QWEN_DRAFT_PACK" --q4_0
fi
```

The reference conversion produced **81 tensors in 405,419,008 bytes** (405.4 MB), down from 790.3 MB for the source weights. The two BF16 selector tables alone account for 254.3 MB. I compared both tables byte for byte with the original Safetensors file. This explains why quantizing the matrices to four bits still leaves about half of the original file size.

Keep the input checksums with your build notes. The packer's `source` label can say `RadixArk` because it selects that label from the model dimensions and layer indices. The input hashes identify the exact OceanZ release used here.

## What to keep

This is the layout after following the download commands and preparing both optional drafters. If you reused existing inputs elsewhere, leave them there and record their paths. Bash variables last only for the current shell.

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
| Main engine | `q4_lite/strata` with `--native` pointing to `trunk40.gguf` and the runtime pack available |
| Embedding table | `--ple-gguf` pointing to the original second shard |
| MTP | `--mtp` pointing to `mtp-rt/` |
| DFlash2 (optional) | `--draft-model` pointing to `dflash2.pack` when using `--draft dflash2` |
| Text server | `pack/tokenizer/` |
| Images | Enable `--vision` and configure the server with `strata-vision` and this model's `QWEN_VISION` |

**Keep the second shard accessible.** The server still needs the PLE table after conversion. For image input, it also needs the projector. The first shard, the original MTP GGUF and the files in `draft/` are inputs for rebuilding the corresponding outputs.
