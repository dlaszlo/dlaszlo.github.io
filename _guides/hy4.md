---
title: "Tencent Hy4-Flash on a 64 GB system"
short: Hy4-Flash
description: "Verify the SQ-64 weights and Engram table, export the tokenizer and check the vision weights."
date: 2026-12-23 10:37:00 +0100
step: 11
model: true
permalink: /localllm/setup/hy4/
---

{% include chapter.html %}

[Tencent’s Hy4-Flash](https://huggingface.co/tencent/Hy4-Flash) is a multimodal model designed to reduce the computation needed to process long inputs. It accepts text and images and generates text, with a published context limit of 1,048,576 tokens. A possible use is reviewing a long technical document alongside its diagrams.

Of its **220 billion parameters**, 64 billion belong to a lookup table called Engram. About **12 billion parameters** are active per token. Strata can read individual entries from an SSD, which makes the model worth considering when the table alone would occupy most of system RAM.

The [Strata catalog](https://github.com/dlaszlo/strata/blob/main/terminal/strata_control/hy4_family.py) recommends SQ-64 for 64 GB of system RAM and at least 8 GB of GPU memory. The three files together take about **121.6 GiB of disk space**. They come ready for Strata. The only conversion is a tokenizer export from the language weights.

The examples use the [Hy4 build](/localllm/setup/strata/#build-the-second-geometry-for-ornith) in `build-cuda/flash_next`. Use one Bash shell for the steps below.

## Choose the files

| File | Size | Purpose |
| --- | ---: | --- |
| `Hy4-Flash-SQ-64.strata` | 57.8 GiB | Main language weights in Strata’s native format. |
| `Hy4-Flash-Engram-Q8.strata` | 62.9 GiB | Required lookup table shared by the SQ builds. |
| `Hy4-Flash-Vision.strata` | 0.87 GiB | Image reader for visual input. |

## Download the weights

Use the [Strata distribution of Hy4-Flash](https://huggingface.co/strata-engine/Hy4-Flash-Strata/tree/995bac227ab7e0d221772be641e2b5954a9fac06) listed in the [download configuration](https://github.com/dlaszlo/strata/blob/main/terminal/data/hy4-sources.json). The revision fixes the contents of all three files even if the publisher updates the default branch.

```bash
cd ~/strata
HY4_DIR="$PWD/models/hy4-flash"
mkdir -p -- "$HY4_DIR"

uvx --from huggingface-hub hf download strata-engine/Hy4-Flash-Strata \
  Hy4-Flash-SQ-64.strata Hy4-Flash-Engram-Q8.strata Hy4-Flash-Vision.strata \
  --revision 995bac227ab7e0d221772be641e2b5954a9fac06 --local-dir "$HY4_DIR"
```

## Verify all three downloads

The [model catalog](https://github.com/dlaszlo/strata/blob/main/terminal/strata_control/hy4_family.py) contains two hashes for Engram. Use the whole-file digest from `FILES` for this check. The engine separately checks a section of the table against the model header to confirm that the two belong together.

```bash
(cd "$HY4_DIR" && sha256sum -c - <<'SUMS'
b2cc38fe4bded35df82a701f9e868ea09c6fcd9be52c8446289e394f804417b2  Hy4-Flash-SQ-64.strata
ab0cf9b3f9c64bd25f6212d4508e7443ab8b9bc133fbccc7bdfb83510a20c2c1  Hy4-Flash-Engram-Q8.strata
ef09bceff8f01b8d226d2dc56aef09cec719b21b45783ee9b5d64e7241b72a09  Hy4-Flash-Vision.strata
SUMS
)
```

Expect three `OK` lines.

## Inspect the language model and image reader

Read both headers without loading the model onto a GPU.

```bash
HY4_ENGINE="$PWD/build-cuda/flash_next/strata-hy4"

"$HY4_ENGINE" --info "$HY4_DIR/Hy4-Flash-SQ-64.strata" \
  --vision "$HY4_DIR/Hy4-Flash-Vision.strata"

"$HY4_ENGINE" --info "$HY4_DIR/Hy4-Flash-Vision.strata"
```

The first command reports the language model and probes the supplied image reader. The second describes the reader itself.

```text
arch=hy4flash layers=42 hidden=3072 vocab=120832 experts=512 eos=120025
drafter=dfly2 images=1 image_pad=120120 image_max_pixels=4194304

arch=hy4flash-vision layers=27 hidden=1152 out_hidden=3072
patch=16 merge=2 tensors=441 image_pad=120120
```

The reader produces vectors of width 3,072 (`out_hidden`), exactly what the language model expects (`hidden`). Both files use token 120120 for image positions. Supplying `--vision` matters here. Without a file to inspect, `images=1` only tells you that the executable supports images.

The language file also contains the DFly2 prediction layers. The engine can use them to propose tokens without a separate draft model download.

## Why the Engram file is separate

The [Engram reader](https://github.com/dlaszlo/strata/blob/main/engine/src/hy4flash/run/hy4_engram.h) uses short sequences of token IDs to compute row numbers in a table of learned vectors. It combines duplicate lookups, then reads the required rows from disk. This explains why SSD performance can matter even after the main model has loaded.

The two metadata checks above leave the Engram file unopened. The engine needs its path through `--engram` when you start the model for inference.

## Prepare the server tokenizer

The SQ-64 file already contains the tokenizer and chat template. They sit in Section 0, a compressed metadata section. The converter reads that section, checks how the tokenizer splits text and writes the files the server expects. It leaves the model weights untouched.

With the Python 3.14 environment from the build chapter, the standard library can decompress Zstandard data directly.

```bash
HY4_TOK="$HY4_DIR/tokenizer"

terminal/.venv/bin/python -B terminal/tools/hy4_tokenizer.py \
  --strata "$HY4_DIR/Hy4-Flash-SQ-64.strata" \
  --out "$HY4_TOK"
```

The converter reported the following values for SQ-64.

```text
tokenizer: vocab 120832, merges 119744, pre deepseek3, specials {'bos': 120000, 'eos': 120025, 'pad': 120002}
```

The vocabulary size (120,832) and the end-of-sequence token (120025) match the engine output. The output label `pre deepseek3` identifies the text splitting rules that Strata uses for this tokenizer.

## Image encoding

For the 128 × 128 test icon, Hy4 divides the picture into 8 × 8 patches of 16 × 16 pixels. Merging each 2 × 2 group leaves a 4 × 4 grid. A separator at the end of each row brings the total to 20 vectors of 3,072 values each. The [server test](/localllm/setup/server/hy4/#verify-the-loaded-model) sends the icon to the model.

## What to keep

```text
~/strata/models/hy4-flash/
├── Hy4-Flash-SQ-64.strata
├── Hy4-Flash-Engram-Q8.strata
├── Hy4-Flash-Vision.strata
└── tokenizer/
    ├── chat_template.jinja
    ├── merges.txt
    ├── token_type.json
    ├── tokenizer.json
    └── vocab.json
```

The engine reads the three weight files through `--native`, `--engram` and `--vision`, respectively. Point the server’s `tokenizer` setting at the entire `tokenizer/` directory. The small `tokenizer.json` holds the settings and special token IDs. The other files supply the chat template, merge rules, token types and vocabulary.

The generated directory takes about 4.2 MiB. You can recreate it from the SQ-64 file alone. In this example, the exported chat template matched the embedded template byte for byte.

## Start the server

Continue with the [server configuration for Hy4-Flash](/localllm/setup/server/hy4/).
