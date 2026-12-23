---
title: "Mistral 5 Nano from the original weights"
short: Mistral 5 Nano
description: "Download the NemoChonk checkpoint and use its index to locate the language, vision and prediction weights across four Safetensors files."
date: 2026-12-23 01:20:00 +0100
step: 6
model: true
permalink: /localllm/setup/nano/
---

{% include chapter.html %}

[Mistral 5 Nano Preview](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview) is published under the name `NemoChonk-Nano-95B-A7B-Preview`. Mistral lists 95.2 billion parameters in total and 6.7 billion active per token. Different tokens can use different experts, so all of the weights must remain accessible.

The Ornith and Qwen4 chapters start with GGUF files. Here we start one step earlier, with Mistral’s original checkpoint. The goal is to prepare a language GGUF for `strata-nemochonk`, separate vision weights and a tokenizer for the server. This chapter currently covers the download and inspection of the source files.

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
