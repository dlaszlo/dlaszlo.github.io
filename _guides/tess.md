---
title: "Tess 4.5 on the Inkling engine"
short: Tess 4.5
description: "Pair a Tess GGUF with the Inkling vision reader, compare CPU and GPU output and export the tokenizer."
date: 2026-12-23 02:45:00 +0100
step: 8
model: true
permalink: /localllm/setup/tess/
---

{% include chapter.html %}

Migel Tissera at Continuity Research developed [Tess 4.5 26B A3B](https://huggingface.co/migtissera/Tess-4.5-26B-A3B) by further training [Inkling 2 Mini](/localllm/setup/inkling/) on software engineering sessions. The focus was coding with tools in English, including tasks that require several rounds of inspecting files, editing code and checking results.

Tess has **26.4 billion parameters**. Each token uses about **3.4 billion distinct parameters**. Repeating part of the network brings the effective computation to about 5.4 billion active parameters per token. Tess retains Inkling’s image encoder, so the two models can share the same vision file.

The language GGUF identifies the architecture as `inkling2_loop`. The [Inkling executable](/localllm/setup/strata/#what-gets-built) can load the published Tess weights directly.

This guide uses `build-cuda/q4_lite/src/inkling2/strata-inkling` from the [CUDA build](/localllm/setup/strata/#compile-only-what-you-need). Use one Bash shell for the steps below.

## Choose the files for Strata

The [publisher’s GGUF release](https://huggingface.co/migtissera/Tess-4.5-26B-A3B-GGUF/tree/1dfcd882a72bff51e261a19ae0952523b6f49e62) includes three files for different jobs.

| File | Purpose | Use in this setup |
| --- | --- | --- |
| `Tess-4.5-Inkling-2-Mini-NVFP4.gguf` | The language model generates the answer. | Required. The release includes NVFP4 experts, Q8_0 weights and F32 loop controllers. |
| `mmproj-Tess-4.5-Inkling-2-Mini-BF16.gguf` | The image projector for llama.cpp uses the `clip` architecture. | Skip it. Strata’s Inkling reader needs a different format. |
| `dspark-Tess-4.5-Inkling-2-Mini-BF16.gguf` | A small draft model proposes tokens for the main model to verify. | Optional. Keep it outside the model directory for the first run. |

The [GGUF loader](https://github.com/dlaszlo/strata/blob/main/engine/src/inkling2/ink_gguf_loader.h) looks for a companion DSpark file in the language model directory. Starting with just the main GGUF makes it easier to verify the model before trying speculative decoding.

For images, the [Strata installer](https://github.com/dlaszlo/strata/blob/main/terminal/setup.py) looks for [Inkling-2-Mini-Vision-v2.strata](https://huggingface.co/strata-engine/Inkling-2-Mini-Strata/blob/5623ceb47d7a01db827460ce1c23e7818a75661b/Inkling-2-Mini-Vision-v2.strata). Store it in the Inkling directory so both configurations can refer to the same file.

## Download the language and vision weights

Allow about 18 GiB of free disk space. The second download runs only if the shared image reader is missing. Both files are checked below, whichever model you prepare first.

```bash
cd ~/strata
TESS_PREP="$PWD/models/tess-4.5-26b-a3b"
INK_PREP="$PWD/models/inkling-2-mini"
TESS_FILE="Tess-4.5-Inkling-2-Mini-NVFP4.gguf"
INK_VISION_FILE="Inkling-2-Mini-Vision-v2.strata"

mkdir -p -- "$TESS_PREP" "$INK_PREP"
uvx --from huggingface-hub hf download migtissera/Tess-4.5-26B-A3B-GGUF \
  "$TESS_FILE" --revision 1dfcd882a72bff51e261a19ae0952523b6f49e62 \
  --local-dir "$TESS_PREP"

test -f "$INK_PREP/$INK_VISION_FILE" ||
  uvx --from huggingface-hub hf download strata-engine/Inkling-2-Mini-Strata \
    "$INK_VISION_FILE" --revision 5623ceb47d7a01db827460ce1c23e7818a75661b \
    --local-dir "$INK_PREP"
```

## Verify the downloads

The first SHA-256 digest comes from the Tess release. The second matches the [Strata Inkling catalog](https://github.com/dlaszlo/strata/blob/main/terminal/strata_control/inkling_family.py).

```bash
printf '%s  %s\n' \
  e9c96d69858679ba20caadf4703c5ef9d7648bac6f3944954679ad2b996cfc79 "$TESS_PREP/$TESS_FILE" \
  34a176505276729b58744fc9ee40a5005bbff9a590d8e1f7dbe82baf33ef07d5 "$INK_PREP/$INK_VISION_FILE" |
  sha256sum -c -
```

Expect two `OK` lines.

## Check both files with the Inkling engine

Use `--info` to inspect the language model and probe the shared vision file in one command.

```bash
cd ~/strata
INK_ENGINE="$PWD/build-cuda/q4_lite/src/inkling2/strata-inkling"

"$INK_ENGINE" --info "$TESS_PREP/$TESS_FILE" \
  --vision "$INK_PREP/$INK_VISION_FILE"
```

Here is the output from the reference run, wrapped for readability.

```text
arch=inkling2_loop format=gguf build=GGUF-NVFP4
layers=24 visits=48 hidden=2304 vocab=200058
experts=128 eos=200006 drafter=none images=1
image_pad=200054 parallel=64 spec_opts=1 dspark_f32_widen=1
```

Keep the `--vision` argument in this check. The [engine’s info command](https://github.com/dlaszlo/strata/blob/main/engine/src/inkling2/ink_main.cpp) defaults to `images=1` if you omit the path. With an explicit path, `images=1` means the probe recognized the file. A failed probe can report `images=0` and print a diagnostic while still returning exit status zero.

### How 24 layers give 48 visits

A layer is a block of the model with its own weights. A visit is one execution of that block. Tess reuses the twelve middle layers three times. The GGUF specifies `loop.start=6`, `loop.end=18` and `loop.count=3`. Layer numbers start at zero and the end index is exclusive.

| Physical layers | Passes | Visits |
| --- | ---: | ---: |
| 0–5 | 1 | 6 |
| 6–17 | 3 | 36 |
| 18–23 | 1 | 6 |
| **Total** | | **48** |

The second pass through layer 6 receives the state produced by layer 17 on the first pass. The weights stay the same while the input changes. The [engine’s execution schedule](https://github.com/dlaszlo/strata/blob/main/engine/src/inkling2/ink_manifest.h) assigns each visit its own attention cache slot. Reusing the middle layers saves weight storage, but the engine still performs all 48 steps.

### Read the other fields

| Fields | Meaning |
| --- | --- |
| `arch`, `format`, `build` | The engine recognized the Inkling loop architecture in a GGUF with NVFP4 weights. |
| `hidden=2304` | Each token’s internal representation has 2,304 components. |
| `vocab=200058` | The vocabulary size before padding for storage. |
| `experts=128` | Each mixture-of-experts layer has 128 routed experts. The GGUF’s separate `expert_used_count` field specifies eight selected per token at each routing step. |
| `eos=200006` | The end-of-sequence token ID. |
| `image_pad=200054` | The token ID marking a position where the model expects an image vector. |
| `drafter=none` | No draft model was loaded. This is expected for the two files selected here. |
| `parallel=64` | The engine’s compiled limit on concurrent slots. Actual capacity depends on memory, configuration and context length. |
| `spec_opts=1`, `dspark_f32_widen=1` | The engine accepts speculative decoding options and can expand selected DSpark tensors to FP32. These flags describe capabilities even when drafting is off. |

### Inspect the vision reader separately

```bash
"$INK_ENGINE" --info "$INK_PREP/$INK_VISION_FILE"
```

```text
arch=inkling2_vision layers=23 hidden=1024 out_hidden=2304
patch=20 merge=2 tensors=422 image_pad=200054
```

The reader projects each image position from its internal width of 1,024 to `out_hidden=2304`, matching Tess’s `hidden=2304`. Both files reserve token 200054 for those positions.

## Predict the image grid for the test icon

The [Inkling image preprocessor](https://github.com/dlaszlo/strata/blob/main/engine/src/inkling2/ink_vision.h) splits the image into 20 × 20 pixel patches. A merge factor of two groups two patches across and two down. Each output position therefore covers a 40 × 40 pixel cell.

For the 128 × 128 Strata icon, three cells would cover only 120 pixels along each axis. The reader adds padding on the right and bottom to reach 160 × 160 pixels. The original pixels keep their size.

```text
128 × 128 pixels
160 × 160 after padding
  8 × 8 patches
  4 × 4 image positions
 16 × 2,304 output values
```

## Build the image encoder test

If you are setting up the server, [export the tokenizer](#export-the-tokenizer-from-the-tess-gguf) next. For a numerical comparison of the two readers, Strata includes a [standalone test program](https://github.com/dlaszlo/strata/blob/main/engine/src/inkling2/cuda/ink_vit_check.cu) that encodes the same picture on the CPU and GPU and compares the vectors. It needs the vision weights alone.

The test is excluded from the default build. Request it explicitly in the existing CUDA build directory.

```bash
cd ~/strata
INK_VIT_CHECK="$PWD/build-cuda/q4_lite/src/inkling2/cuda/strata-inkling-vit-check"

cmake --build build-cuda/q4_lite --target strata-inkling-vit-check &&
  readelf -d "$INK_VIT_CHECK" | grep -E 'RUNPATH|RPATH'
```

With the build settings in this guide, expect `$ORIGIN` in the library search path.

## Compare CPU and GPU image encoding

Use `nvidia-smi -L` to list the GPUs. Set `INK_GPU` to the CUDA device index for the test. The example uses the first visible GPU.

```bash
INK_GPU=0
cd ~/strata
"$INK_VIT_CHECK" \
  --vision "$INK_PREP/$INK_VISION_FILE" \
  --image app/desktop/src-tauri/icons/128x128.png \
  --gpu "$INK_GPU" --reps 3
```

The program compares one CPU encoding against the first GPU encoding. It then times three more GPU runs and reports the median.

Look for `16 image tokens (S=65)`. The two counts refer to different stages. The vision transformer processes 64 patches and one extra classification token (CLS). The merger groups the patches into 16 positions. Each output vector has 2,304 components, so the test compares 36,864 numbers.

Read the last two lines together. Each row represents one image position.

- `max abs` and `mean abs` measure the largest and average absolute differences between corresponding components.
- `max relative error per row` measures the largest vector difference relative to the length of its CPU reference vector.
- `cosine per row` measures how closely the two vectors point in the same direction. Values near 1 indicate similar directions. The minimum helps reveal a single poorly matching position that the mean could hide.

Check that the values are finite. The test catches mismatched output sizes but sets no numerical acceptance threshold.

### Results for the 128 × 128 icon

The reference run on an RTX 4070 Ti SUPER produced 16 image vectors, as predicted. The GPU reader selected `tc2`. This [CUDA implementation](https://github.com/dlaszlo/strata/blob/main/engine/src/inkling2/cuda/ink_vision_cuda.cuh) splits each FP32 activation into a leading BF16 value and a smaller BF16 correction. It combines the two contributions to retain more precision than a single BF16 value would provide.

| Measurement | Observed value |
| --- | ---: |
| GPU reader load | 417 ms |
| CPU encoding, one run | 8,192 ms |
| First GPU encoding after loading | 97 ms |
| Median of three additional GPU encodings | 4 ms |
| GPU memory used by loading the reader | 618 MiB |
| Maximum absolute difference | 2.337 × 10⁻⁵ |
| Mean absolute difference | 2.304 × 10⁻⁶ |
| Largest relative error across the 16 vectors | 0.002496% |
| Minimum and mean cosine similarity | 1.00000000 |

Both cosine statistics rounded to one at eight decimal places. The nonzero absolute differences show that the CPU and GPU results still differ slightly. The 4 ms figure applies to a small icon with the GPU reader already loaded. A first request may also pay the load cost. The single CPU run and three warm GPU runs do not establish a general speed ratio for screenshots.

## Export the tokenizer from the Tess GGUF

The Inkling executable extracts the vocabulary, merge rules and chat template from the language GGUF. Use a fresh directory to preserve any earlier export.

```bash
TESS_TOK="${TESS_PREP:?}/tokenizer"
mkdir -- "$TESS_TOK" &&
  "$INK_ENGINE" --export-tokenizer "$TESS_PREP/$TESS_FILE" "$TESS_TOK" &&
  ls -lh "$TESS_TOK"
```

Expect a 6,868-byte `chat_template.jinja` and a 9,295,472-byte `tokenizer.hf.json` reconstructed from the GGUF token tables.

## Prepare the server tokenizer

Use the [Inkling tokenizer converter](https://github.com/dlaszlo/strata/blob/main/terminal/tools/inkling_tokenizer.py) from the Strata checkout. It checks the text splitting rules and separates the data into files that the server reads directly.

```bash
terminal/.venv/bin/python -B terminal/tools/inkling_tokenizer.py \
  --hf-json "$TESS_TOK/tokenizer.hf.json" \
  --template "$TESS_TOK/chat_template.jinja" \
  --out "$TESS_TOK"
```

The converter reported 200,058 vocabulary entries, 424,413 merge rules and the `o200k` pre-tokenizer. It also reported the beginning-of-sequence ID (`bos=200028`), end-of-sequence ID (`eos=200006`) and padding ID (`pad=199999`). The end-of-sequence ID matches the engine’s `--info` output. Text padding and the image placeholder (`image_pad=200054`) use different IDs.

| File in `tokenizer/` | Purpose |
| --- | --- |
| `tokenizer.hf.json` | Full export used as input to the converter. Keep it if you want to repeat the conversion. |
| `tokenizer.json` | Small Strata configuration with token counts, text splitting rules and special IDs. |
| `vocab.json` | Maps token strings to numeric IDs. |
| `merges.txt` | Lists the ordered rules for joining smaller token pieces. |
| `token_type.json` | Identifies the type of each vocabulary entry, including special tokens. |
| `chat_template.jinja` | Formats the conversation. The converter reads the exported template and writes the same text to the output directory. |

The vocabulary calls token 200054 `<|unused_200054|>`. The [Inkling server integration](https://github.com/dlaszlo/strata/blob/main/terminal/serve/inkling_kind.py) deliberately uses that reserved entry as its image placeholder. This is the `image_pad` ID reported by both files above.

## What to keep

```text
~/strata/models/
├── tess-4.5-26b-a3b/
│   ├── Tess-4.5-Inkling-2-Mini-NVFP4.gguf
│   └── tokenizer/
│       ├── chat_template.jinja
│       ├── merges.txt
│       ├── token_type.json
│       ├── tokenizer.hf.json
│       ├── tokenizer.json
│       └── vocab.json
└── inkling-2-mini/
    └── Inkling-2-Mini-Vision-v2.strata
```

## Start the server

Continue with the [server configuration for Tess](/localllm/setup/server/tess/).
