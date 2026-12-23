---
title: "Mistral 5 Nano from the original weights"
short: Mistral 5 Nano
description: "Inspect the NemoChonk checkpoint, set up the llama.cpp converter and prepare a CPU environment for Nano vision."
date: 2026-12-23 01:20:00 +0100
step: 6
model: true
permalink: /localllm/setup/nano/
---

{% include chapter.html %}

[Mistral 5 Nano Preview](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview) is published under the name `NemoChonk-Nano-95B-A7B-Preview`. Mistral lists 95.2 billion parameters in total and 6.7 billion active per token. Different tokens can use different experts, so all of the weights must remain accessible.

The Ornith and Qwen4 chapters start with GGUF files. Here we start one step earlier, with Mistral’s original checkpoint. The goal is to prepare a language GGUF for `strata-nemochonk`, separate vision weights and a tokenizer for the server. This chapter covers the source files and the tools needed to convert them.

## Download the source checkpoint

Start in the [Strata checkout](/localllm/setup/strata/#get-the-source). The four weight files contain 63.28 GB of tensor data, about 59 GiB. If you plan to keep both source and output on the same drive, budget roughly 130 GiB of free space before downloading. This includes room for the converted model, image weights and temporary files.

```bash
cd ~/strata
NANO_NAME="NemoChonk-Nano-95B-A7B-Preview"
NANO_REV="734979ee6f2e51b194a223139ce58b00f7a6dde2"
NANO_PREP="$PWD/models/nemochonk-nano-95b-a7b"
NANO_SRC="$NANO_PREP/source"
df -h .
```

`NANO_REV` selects a [specific release of the original files](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview/tree/734979ee6f2e51b194a223139ce58b00f7a6dde2). Read the model card and license before downloading. If Hugging Face requests authentication, sign in with `uvx --from huggingface-hub hf auth login` first.

If you already have this release, set `NANO_SRC` to the directory containing `params.json` and skip the download. The source and output can live on different drives.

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

An archive may also contain a `SHA256SUMS` file for integrity checks. The index tells you where to find a tensor. It cannot tell you whether the bytes arrived intact.

## Locate the image and language weights

The index is about 5 MB. Reading it lets you inspect the layout without loading the weights. The program counts how many tensor names point to each shard, then looks up the first image projection and the language output matrix.

```bash
terminal/.venv/bin/python - "$NANO_SRC" <<'PY'
from collections import Counter
import json
import sys
from pathlib import Path

src = Path(sys.argv[1])
index = json.loads((src / "consolidated.safetensors.index.json").read_text())
weights = index["weight_map"]
print("Tensors:", len(weights))
print("Weight bytes:", index["metadata"]["total_size"])
for name, count in sorted(Counter(weights.values()).items()):
    print(name, count)
print("Image input:", weights["vision_encoder.patch_conv.weight"])
print("Language output:", weights["output.weight"])
PY
```

For the release above, the output is as follows.

```text
Tensors: 60861
Weight bytes: 63283851710
consolidated-00001-of-00004.safetensors 19285
consolidated-00002-of-00004.safetensors 22578
consolidated-00003-of-00004.safetensors 16962
consolidated-00004-of-00004.safetensors 2036
Image input: consolidated-00003-of-00004.safetensors
Language output: consolidated-00004-of-00004.safetensors
```

All 276 tensors used by Strata’s [Nano image reader](https://github.com/dlaszlo/strata/blob/main/terminal/tools/nano_vision.py) are in shard 3, alongside language weights. The smallest file, shard 4, holds many multi-token prediction tensors **and** `output.weight`, the matrix that produces the language model’s vocabulary scores. Keep all four shards available for conversion, even if you intend to disable MTP.

## Read the architecture in params.json

```bash
cat "$NANO_SRC/params.json"
```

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

Each routed expert has two weight matrices. The first takes a vector from 768 values to 4,096 and the second projects it back to 768. Together they contain 2 × 768 × 4,096 = 6,291,456 weights. You can calculate the totals from the configuration without loading the model.

```bash
terminal/.venv/bin/python - "$NANO_SRC/params.json" <<'PY'
import json, sys
from pathlib import Path

cfg = json.loads(Path(sys.argv[1]).read_text())
moe = cfg["moe"]
layers = cfg["hybrid_layer_pattern"].count("E")
experts = moe["num_experts"]
active = moe["num_experts_per_tok"]
per_expert = 2 * moe["expert_latent_dim"] * moe["expert_hidden_dim"]

print("MoE sublayers:", layers)
print("Routed experts per token:", layers * active, "of", layers * experts)
print("Routed weights in the model:", f"{layers * experts * per_expert:,}")
print("Routed weights per token:", f"{layers * active * per_expert:,}")
PY
```

```text
MoE sublayers: 28
Routed experts per token: 280 of 14336
Routed weights in the model: 90,194,313,216
Routed weights per token: 1,761,607,680
```

These figures cover only the routed experts. The shared experts, attention, routers and other parts of the model contribute to Mistral’s overall figure of 6.7 billion active parameters. The practical consequence is that a token skips about 88.4 billion routed weights, but the next token may need a different set. The converter must preserve all the experts.

## Set up the conversion tools

Three programs have distinct roles in this setup.

| Program | Job | When you need it |
|---|---|---|
| [llama.cpp’s Python converter](https://github.com/ggml-org/llama.cpp/blob/b13456/convert_hf_to_gguf.py) | Reads the Mistral checkpoint and writes a language GGUF. | Once per conversion |
| [Strata’s Nano image reader](https://github.com/dlaszlo/strata/blob/main/terminal/tools/nano_vision.py) | Extracts the vision weights and uses them on the CPU to encode pictures. | During preparation and when serving images |
| `strata-nemochonk` | Runs the language model and accepts image vectors from the server. | At inference time |

We use llama.cpp as a conversion tool. The Python script runs from the source checkout, so you can skip compiling the llama.cpp inference engine. The [Strata build](/localllm/setup/strata/#compile-only-what-you-need) supplies the executable that will actually serve Nano.

### Create a separate Python environment

Start in the Strata checkout with [uv installed](/localllm/setup/strata/#python-tools-for-the-next-steps). If you opened a new shell, set `NANO_PREP` and `NANO_SRC` again using the paths you chose above.

```bash
cd ~/strata
mkdir -p -- "${NANO_PREP:?Set NANO_PREP first}"
df -h "$NANO_PREP"
uv --version
```

Create the environment once. If `.venv-nano` already exists, skip the first command and check the existing interpreter. The reference setup used Python 3.12.13.

```bash
uv venv --relocatable --python 3.12 .venv-nano
.venv-nano/bin/python --version
```

The server keeps its own packages in `terminal/.venv`. Installing the converter and image libraries in `.venv-nano` lets us choose versions independently. The commands below name the interpreter explicitly, so you can leave both environments inactive in your shell.

### Install CPU PyTorch

The converter rearranges weights and the image reader runs on the CPU. The CUDA build of Strata handles GPU inference separately. Use the CPU package index for this command only.

```bash
uv pip install --python .venv-nano/bin/python \
  --index-url https://download.pytorch.org/whl/cpu \
  'torch==2.11.0+cpu'
```

`--python` selects the environment to modify. The `+cpu` suffix selects the CPU build of PyTorch. The next command uses the usual Python package index for the other dependencies.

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

Expect `2.11.0+cpu None`. The second value describes the CUDA version used to build this Python package. It says nothing about your system CUDA installation or the Strata executable.

### Get the llama.cpp converter

Use [llama.cpp release b13456](https://github.com/ggml-org/llama.cpp/tree/b13456) for this walkthrough. The repository includes `convert_hf_to_gguf.py`, the model-specific conversion code and the matching `gguf-py` library. Keep them together. A separate `pip install gguf` is unnecessary here.

Run the clone once. If you already have this release, set `LLAMA_CPP` to that checkout and skip the clone. The new directory below is inside `~/strata` and separate from the model files.

```bash
cd ~/strata
LLAMA_CPP="$PWD/build-tools/llama.cpp"
git clone --depth 1 --branch b13456 \
  https://github.com/ggml-org/llama.cpp.git "$LLAMA_CPP"
```

Git may report a detached HEAD because the checkout follows a release tag. The first command below should print `b13456`. The next two check that both Python programs can start without loading any weights.

```bash
git -C "$LLAMA_CPP" describe --tags --exact-match HEAD
.venv-nano/bin/python "$LLAMA_CPP/convert_hf_to_gguf.py" --help
.venv-nano/bin/python -I terminal/tools/nano_vision.py --help
```

Look for `--mistral-format`, `--outtype` and `--no-mtp` in the converter help. The vision tool should list `extract`, `check` and `encode`. If either fails to import a package, check the interpreter path before installing anything into the server environment.

## How Nano handles pictures

For Nano, this guide uses the Strata fork’s [`nano_vision` integration](https://github.com/dlaszlo/strata/blob/main/terminal/serve/nemochonk_kind.py). Ornith and Qwen4 use a projector GGUF with `strata-vision`. Nano’s reader takes its 276 BF16 tensors directly from the original checkpoint and writes them to `vision.safetensors`. Keep `.venv-nano` after conversion because the server will use that Python environment for image requests.

```text
Image → nano_vision.py + vision.safetensors
      → image vectors, 3,072 values per position
      → Strata server → strata-nemochonk
```

On Linux this integration requires a language GGUF, `--deterministic` and one concurrent request. The server enables `--image-rows` when configured with `nano_vision`. The checks above verify the programs can start. Testing image input also requires extracting the weights, encoding a real picture and checking the model’s response.
