---
title: "Mistral 5 Nano from the original weights"
short: Mistral 5 Nano
description: "Inspect the NemoChonk checkpoint, set up the llama.cpp converter and prepare a CPU environment for Nano vision."
date: 2026-12-23 01:20:00 +0100
step: 7
model: true
permalink: /localllm/setup/nano/
---

{% include chapter.html %}

[Mistral 5 Nano Preview](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview) is a text and image model from Mistral AI, pretrained jointly with NVIDIA. Mistral publishes the weights as `NemoChonk-Nano-95B-A7B-Preview`. The two names refer to the same release.

Mistral designed Nano for long documents and extended agent sessions. Its **95.2 billion parameters** include **6.7 billion active per token**. The model supports a million-token context and three reasoning levels, `low`, `high` and `max`.

This chapter converts the language weights to GGUF, extracts the image weights and keeps `tekken.json` for the server’s first start.

This guide uses `build-cuda/q4_lite/nemochonk/strata-nemochonk` from the [CUDA build](/localllm/setup/strata/#compile-only-what-you-need). Use one Bash shell for the steps below.

## Download the source checkpoint

Start in the [Strata checkout](/localllm/setup/strata/#get-the-source). The four weight files contain 63.28 GB of tensor data, about 59 GiB. If you plan to keep both source and output on the same drive, budget roughly 130 GiB of free space before downloading. This includes room for the converted model, image weights and temporary files.

```bash
cd ~/strata
NANO_NAME="NemoChonk-Nano-95B-A7B-Preview"
NANO_REV="734979ee6f2e51b194a223139ce58b00f7a6dde2"
NANO_PREP="$PWD/models/nemochonk-nano-95b-a7b"
NANO_SRC="$NANO_PREP/source"
mkdir -p -- "$NANO_SRC"
df -h "$NANO_SRC"
```

`NANO_REV` selects a [specific release of the original files](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview/tree/734979ee6f2e51b194a223139ce58b00f7a6dde2). Read the model card and license before downloading. If Hugging Face requests authentication, sign in with `uvx --from huggingface-hub hf auth login` first.

```bash
uvx --from huggingface-hub hf download "mistralai/$NANO_NAME" \
  --revision "$NANO_REV" --local-dir "$NANO_SRC"
```

## Identify the files

```bash
ls -lh "$NANO_SRC"
```

| File | What it contains |
|---|---|
| `README.md` and `LICENSE.md` | The model card and the terms for this release. |
| `params.json` | The architecture, including layer counts, expert routing and the image encoder. |
| `tekken.json` | Mistral’s tokenizer data, including rules for splitting text and the vocabulary. |
| `consolidated-00001-of-00004.safetensors` through `00004` | Four parts of one checkpoint. A single part can contain tensors from several components. |
| `consolidated.safetensors.index.json` | A map from each tensor name to the file containing it. |

The index maps tensor names to files. To check the contents, compare all seven inputs with the [published checkpoint](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview/tree/734979ee6f2e51b194a223139ce58b00f7a6dde2) before conversion.

```bash
(cd "$NANO_SRC" && sha256sum -c - <<'SUMS'
f7a6ffbcbe96242076b318ede8d13e9e38564722a32408d8518a8120ba25ba3e  consolidated-00001-of-00004.safetensors
6b7d762f3d42c0814af95b8072eeb80cf6fdf84bce5a11872cc76d8d7b5f156e  consolidated-00002-of-00004.safetensors
c223213ae9037270e62d21d140c9df7dea0811c7f7cd5586b2cb1eeb59e3e1c5  consolidated-00003-of-00004.safetensors
259048d286b6ba23b26c9664336be73976a7d9f296ac975420152c9a26b5bf54  consolidated-00004-of-00004.safetensors
9e0350894488e0523c593261ce9a952fb89ef2c8b086ad75cba7943c848bd36c  consolidated.safetensors.index.json
71eac6d54e6636845b090254b840e7950992e0be5ff4a0fe0ef5e8fa03b4a297  params.json
27aeaa4a09f008272de4fb4636d39e11822ac0fe6b6c7431344a191d8f1bb70c  tekken.json
SUMS
)
```

Continue when all seven checks report `OK`.

## Locate the image and language weights

The index maps 60,861 tensor names to four files. The division between shards matters when preparing the vision weights.

All 276 tensors used by Strata’s [Nano image reader](https://github.com/dlaszlo/strata/blob/main/terminal/tools/nano_vision.py) are in shard 3, alongside language weights. The smallest file, shard 4, holds many multi-token prediction tensors **and** `output.weight`, the matrix that produces the language model’s vocabulary scores. Keep all four shards available for conversion, even if you intend to disable MTP.

## Read the architecture in params.json

The name `95B-A7B` describes two different costs. Storage depends on the total number of weights. The work to generate one token depends in part on which weights the model uses for that token. The `moe` section and `hybrid_layer_pattern` show how these numbers can be so different.

| Setting | Value | Meaning |
|---|---:|---|
| `n_layers` | 72 | Number of sublayers in the main model’s hybrid pattern |
| `dim` | 3,072 | Width of the language model’s internal representation |
| `moe.num_experts` | 512 | Routed experts available in each mixture-of-experts sublayer |
| `moe.num_experts_per_tok` | 10 | Experts the router selects for each token at that sublayer |
| `moe.num_shared_experts` | 1 | Additional expert used for every token at that sublayer |
| `moe.expert_latent_dim` | 768 | Width of the vector passed to the routed experts |
| `moe.expert_hidden_dim` | 4,096 | Width inside each routed expert |

In [Strata’s configuration reader](https://github.com/dlaszlo/strata/blob/main/engine/src/nemochonk/nc_config.hpp), each `E` in the pattern denotes a mixture-of-experts sublayer. There are 28 of these. Each has its own set of 512 experts. A token passes through all 28 routers, each of which selects ten experts independently.

Each routed expert has two weight matrices. The first takes a vector from 768 values to 4,096 and the second projects it back to 768. Together they contain 2 × 768 × 4,096 = 6,291,456 weights. Across 28 sublayers there are 14,336 routed experts. Each token uses 280 of them, about 1.76 billion of the 90.19 billion routed weights.

These figures cover only the routed experts. The shared experts, attention, routers and other parts of the model contribute to Mistral’s overall figure of 6.7 billion active parameters. The practical consequence is that a token skips about 88.4 billion routed weights, but the next token may need a different set. The converter must preserve all the experts.

## Set up the conversion tools

| Program | Job | When you need it |
|---|---|---|
| [llama.cpp’s Python converter](https://github.com/ggml-org/llama.cpp/blob/b13456/convert_hf_to_gguf.py) | Reads the Mistral checkpoint and writes a language GGUF. | Once per conversion |
| [Strata’s Nano image reader](https://github.com/dlaszlo/strata/blob/main/terminal/tools/nano_vision.py) | Extracts the vision weights and uses them on the CPU to encode pictures. | During preparation and when serving images |
| `strata-nemochonk` | Runs the language model and accepts image vectors from the server. | At inference time |

The llama.cpp converter runs directly from its Python source. You can skip the llama.cpp build.

### Create a separate Python environment

Use a separate Python 3.12 environment for conversion and image encoding. This keeps the server’s packages in `terminal/.venv` independent of PyTorch and the Mistral libraries.

The reference setup used Python 3.12.13. If `.venv-nano` already exists, check its interpreter before reusing it.

```bash
uv venv --relocatable --python 3.12 .venv-nano
.venv-nano/bin/python --version
```

### Install CPU PyTorch

Use the CPU package index for PyTorch only.

```bash
uv pip install --python .venv-nano/bin/python \
  --index-url https://download.pytorch.org/whl/cpu \
  'torch==2.11.0+cpu'
```

The `+cpu` suffix selects the CPU build. Install the other dependencies from the default Python package index.

```bash
uv pip install --python .venv-nano/bin/python \
  'numpy==2.2.6' 'transformers==4.57.6' 'safetensors==0.8.0' \
  'mistral-common[image]==1.13.1' 'pillow==13.0.0' \
  'opencv-python-headless==5.1.0.95' 'sentencepiece==0.2.3' \
  'protobuf==4.25.9' 'tiktoken==0.14.0'
```

NumPy and Safetensors provide access to the weight arrays. Transformers and the Mistral libraries support the model configuration and tokenizer. The `[image]` extra brings in image processing support. Pillow and OpenCV handle image input and preprocessing.

Check the environment before opening the large checkpoint.

```bash
uv pip check --python .venv-nano/bin/python
.venv-nano/bin/python -c 'import torch; print(torch.__version__, torch.version.cuda)'
```

Expect `2.11.0+cpu None`. `None` refers to CUDA support in this PyTorch build.

### Get the llama.cpp converter

Use [llama.cpp release b13456](https://github.com/ggml-org/llama.cpp/tree/b13456) for this walkthrough. The repository includes `convert_hf_to_gguf.py`, the model-specific conversion code and the matching `gguf-py` library. Keep them together. A separate `pip install gguf` is unnecessary here.

Run the clone once. The new directory below is inside `~/strata` and separate from the model files.

```bash
cd ~/strata
LLAMA_CPP="$PWD/build-tools/llama.cpp"
git clone --depth 1 --branch b13456 \
  https://github.com/ggml-org/llama.cpp.git "$LLAMA_CPP"
```

Git may report a detached HEAD because the checkout follows a release tag.

## Write the language GGUF

After downloading the checkpoint, allow about 54 GiB for the GGUF and 3.1 GiB for the vision weights. Keep the four shards until both steps finish.

- `--mistral-format` selects the reader for the original Mistral files, including `params.json` and `tekken.json`.
- `--outtype bf16` sets the default output precision. The [Nano converter](https://github.com/ggml-org/llama.cpp/blob/b13456/conversion/nemochonk.py) packs the routed experts and their scales into MXFP4 tensors. Expanding those weights to BF16 would make the model much larger.
- `--no-mtp` leaves out the optional multi-token prediction module. This profile uses the main model for generation. The image reader gets its weights separately from the original checkpoint.

The environment settings hide the GPUs and keep Hugging Face Hub offline for this command. Python’s `-B` skips writing bytecode caches.

The file check protects an existing output from being overwritten.

```bash
NANO_GGUF="${NANO_PREP:?}/${NANO_NAME:?}-BF16-MXFP4.gguf"
test ! -e "${NANO_GGUF:?}" &&
  CUDA_VISIBLE_DEVICES="" HF_HUB_OFFLINE=1 \
  .venv-nano/bin/python -B "$LLAMA_CPP/convert_hf_to_gguf.py" \
  "$NANO_SRC" --mistral-format --outtype bf16 --no-mtp \
  --outfile "$NANO_GGUF" &&
  ls -lh "$NANO_GGUF"
```

The final `ls` runs only if the converter reports success. In the reference run the converter printed `n_tensors = 1048, total_size = 58.0G`. Here is what went into those 1,048 tensors.

| Storage type | Tensors | Bytes of tensor data |
| --- | ---: | ---: |
| MXFP4 | 56 | 47,915,728,896 |
| BF16 | 394 | 9,902,751,744 |
| F32 | 598 | 187,001,404 |
| Total | 1,048 | 58,005,482,044 |

The writer displays decimal gigabytes. The same data occupies about 54 GiB in binary units. The final file also contains the tokenizer, model metadata, tensor directory and alignment padding.

### Check the exported file

The converter can derive `general.name` and `general.finetune` from the input directory name. Converting the same checkpoint from two differently named directories can change the header length, padding and checksum. Use the same input directory name when trying to reproduce a file byte for byte.

First check that the exported directory of tensors describes the expected architecture and that every tensor fits inside the file. This catches a truncated output even if the header is readable.

```bash
PYTHONPATH=terminal/tools terminal/.venv/bin/python -B - "$NANO_GGUF" <<'PY'
import sys
from gguf_reader import GGUFFile

model = GGUFFile(sys.argv[1])
assert model.metadata["general.architecture"] == "nemochonk"
assert model.by_type() == {"MXFP4": 56, "BF16": 394, "F32": 598}
size = model.path.stat().st_size
for tensor in model.tensors:
    length = tensor.expected_bytes()
    assert length and model.data_start + tensor.offset + length <= size, tensor.name
print("Nano GGUF OK")
PY
```

To record a checksum, run the following command after a successful conversion. It reads the entire file once. Running it from the model directory keeps the filename in the checksum list relative, so the directory can move.

```bash
(cd "$NANO_PREP" && sha256sum "${NANO_GGUF##*/}" > GGUF.SHA256SUMS)
```

`${NANO_GGUF##*/}` extracts the filename from the path. On a later copy, run `(cd "$NANO_PREP" && sha256sum -c GGUF.SHA256SUMS)` to verify the bytes against that record. Keep any earlier reference checksum separate until you have compared the two conversions.

## How Nano handles pictures

For Nano, this guide uses the Strata fork’s [`nano_vision` integration](https://github.com/dlaszlo/strata/blob/main/terminal/serve/nemochonk_kind.py). Nano’s reader takes its 276 BF16 tensors directly from the original checkpoint and writes them to `vision.safetensors`. Keep `.venv-nano` after conversion because the server will use that Python environment for image requests.

```text
Image → nano_vision.py + vision.safetensors
      → image vectors, 3,072 values per position
      → Strata server → strata-nemochonk
```

On Linux this integration requires a language GGUF, `--deterministic` and one concurrent request. The server enables `--image-rows` when configured with `nano_vision`.

### Extract the vision weights

```bash
cd ~/strata
NANO_VISION="${NANO_PREP:?}/vision.safetensors"

.venv-nano/bin/python -I -B terminal/tools/nano_vision.py extract \
  --source "${NANO_SRC:?}" \
  --output "$NANO_VISION"
```

`-I` runs Python in isolated mode, ignoring user site packages and `PYTHON*` environment variables. The extractor reads `params.json` to verify the architecture and uses the tensor index to locate the weights. It checks each tensor’s shape and BF16 type, then copies the selected weights without changing their precision. It refuses to overwrite an existing output.

Expect `{"tensors": 276}` and a file of about 3.1 GiB. Here is how those tensors contribute to the image representation.

| Component | Tensors | Role |
| --- | ---: | --- |
| `vision_encoder` | 272 | Splits the image into 14 × 14 pixel patches and processes them through 30 transformer layers. |
| `pre_mm_projector_norm` | 1 | Normalizes the visual features. |
| `patch_merger` | 1 | Combines each 2 × 2 group of adjacent patches into one position. |
| `vision_language_adapter` | 2 | Maps each position to the 3,072 values expected by the language model. |

### Check the saved weights and Python environment

```bash
.venv-nano/bin/python -I -B terminal/tools/nano_vision.py check \
  --weights "$NANO_VISION"
```

Look for `"tensors": 276`. The reader checks the name, dimensions and BF16 type of each required tensor in the saved file. It also imports the image preprocessing libraries. The `versions` array lists Python, PyTorch, NumPy, OpenCV, mistral-common, Pillow and Safetensors, in that order. Keep this output if you need to compare two installations.

### Encode the Strata icon on the CPU

For a first installation, [keep the tokenizer with the model](#keep-the-tokenizer-with-the-model) and test the picture through the server. To inspect the raw image vectors separately, use the 128 × 128 icon. Run this from the Strata checkout. The reader requires a new output file. Use a temporary directory so the test can be repeated.

```bash
cd ~/strata
NANO_TEST=$(mktemp -d build-cuda/nano-icon.XXXXXXXX) &&
.venv-nano/bin/python -I -B terminal/tools/nano_vision.py encode \
  --weights "$NANO_VISION" \
  --input app/desktop/src-tauri/icons/128x128.png \
  --output "$NANO_TEST/icon.f32" \
  --threads 4
```

With the preprocessing library used here, expect `"cols": 5` and `"rows": 5`. Each image position covers a 2 × 2 group of 14 × 14 pixel patches. That gives a stride of 28 pixels along each axis. Rounding 128 / 28 up gives five positions per side. The preprocessor resizes the icon to 140 × 140 pixels, the encoder processes 10 × 10 patches, and the merger reduces them to a 5 × 5 grid.

### Why does a 5 × 5 image grid produce 30 token IDs?

The encoder prints a single list of IDs in the terminal and writes the image vectors to a separate file. **Only the 25 positions inside the box have vectors in the file.** The five markers to the right tell the language model where each row ends.

```text
  Image positions  Marker
┌────────────────┐
│ 10 10 10 10 10 │ 12
│ 10 10 10 10 10 │ 12
│ 10 10 10 10 10 │ 12
│ 10 10 10 10 10 │ 12
│ 10 10 10 10 10 │ 13
└────────────────┘
```

| ID | Meaning | Count |
| --- | --- | ---: |
| `10` | `[IMG]` marks the position of the next image vector. | 25 |
| `12` | `[IMG_BREAK]` separates two rows. | 4 |
| `13` | `[IMG_END]` closes the final row and the image. | 1 |

The first five `10` markers use vectors 1 through 5. At `12`, the language model supplies its own embedding for the row break. The next `10` uses vector 6, the leftmost position in the second row. The same ID can represent different parts of the icon because the visual information lives in the vectors.

### Inspect the raw image vectors

Each vector contains 3,072 values, matching the language model’s `dim` setting. Each value takes four bytes. That accounts for the entire file we measured, **25 × 3,072 × 4 = 307,200 bytes**. Unlike the SVE1 files in the Qwen4 and Ornith tests, this file has no header.

Use the `rows` and `cols` from the encoder’s JSON output for the picture you encoded. For this icon both are 5.

```bash
.venv-nano/bin/python -I -B - "$NANO_TEST/icon.f32" <<'PY'
import sys
from pathlib import Path
import numpy as np

path = Path(sys.argv[1])
rows, cols, dim = 5, 5, 3072
assert path.stat().st_size == rows * cols * dim * 4
data = np.fromfile(path, dtype="<f4").reshape(rows * cols, dim)

print("Matrix shape:", data.shape)
print("First token, first 10 values:", data[0, :10])
print("Minimum:", data.min())
print("Maximum:", data.max())
print("All finite:", np.isfinite(data).all())
assert np.isfinite(data).all() and np.any(data)
PY
```

The NumPy type `<f4` reads each four-byte float in little-endian order. The matrix should have shape `(25, 3072)`. Its first row corresponds to the top-left grid position. The final assertion catches NaNs, infinities and a matrix of all zeros.

After inspecting the matrix, remove the test output.

```bash
rm -- "${NANO_TEST:?}/icon.f32" && rmdir -- "$NANO_TEST"
```

## Keep the tokenizer with the model

Keep Mistral’s `tekken.json` beside the GGUF so the server can build its tokenizer independently of the source checkpoint.

```bash
cp -n -- "$NANO_SRC/tekken.json" "$NANO_PREP/tekken.json"
cmp -- "$NANO_SRC/tekken.json" "$NANO_PREP/tekken.json" && echo "Tokenizer OK"
```

`cp -n` preserves an existing copy. `cmp` reports any difference between that copy and the checkpoint.

When the configured tokenizer directory is missing, the [Strata server](https://github.com/dlaszlo/strata/blob/main/terminal/serve/server.py) can use [`convert_tekken`](https://github.com/dlaszlo/strata/blob/main/terminal/tools/nemochonk_tokenizer.py) to generate the vocabulary and merge rules. Without a local `chat_template.jinja`, the converter uses Strata’s bundled Nano template.

The server writes the tokenizer files on first start.

## What to keep

```text
~/strata/models/nemochonk-nano-95b-a7b/
├── NemoChonk-Nano-95B-A7B-Preview-BF16-MXFP4.gguf
├── GGUF.SHA256SUMS
├── tekken.json
└── vision.safetensors
```

`GGUF.SHA256SUMS` covers the language file alone. Keep `source/` if you want to repeat the conversion or extraction.

## Start the server

Continue with the [server configuration for Nano](/localllm/setup/server/nano/).
