---
title: "Ornith 1.5 with vision"
description: "Check two ready-made GGUF files, extract the tokenizer and test image encoding before starting the language model."
date: 2026-12-22 16:00:00 +0100
step: 4
model: true
short: Ornith 1.5
permalink: /localllm/setup/ornith/
image:
  path: /assets/img/ornith.svg
  alt: "An origami bird and a grid of image patches"
---

{% include chapter.html %}

Ornith 1.5 comes as two ready-to-use GGUF files. The larger one contains the language model. The smaller one lets the image reader turn pixels into vectors that the language model understands.

You can leave both sets of weights in their original format. The only export you need is a small tokenizer for the server. You can also test the image reader before loading the language model.

## Choose the right executable

Follow [Building Strata from source](/localllm/setup/strata/) first. Start in `~/strata`, the checkout used throughout this guide. The Python environment and `uvx` from that guide are used below.

```bash
cd ~/strata
./build-cuda/flash_next/strata --geometry
test -x build-cuda/vision/bin/strata-vision && echo 'Reader found'
terminal/.venv/bin/python --version
```

The first line should identify `flash_next`. That's the main executable used for this profile. If it reports `q4_lite`, check the directory. Both binaries have the same filename.

## What to download

Download the [Ornith AI Q4_K_M release](https://huggingface.co/ornith-ai/Ornith-1.5-35B-A3B-GGUF). The model name describes roughly 35 billion parameters in total and 3 billion active per token. A mixture-of-experts model selects only some of its experts for each token, but the weights of the other experts still need storage.

| File | Size in bytes | Used by |
|---|---:|---|
| `Ornith-1.5-35B-Q4_K_M.gguf` | 21,713,463,040 | The main engine, for language generation |
| `mmproj-Ornith-1.5-35B-BF16.gguf` | 902,822,240 | The CPU image reader, for image encoding and projection |

GGUF holds both tensors and metadata. `Q4_K_M` is a mixed quantization preset for the language weights. `BF16` is a 16-bit floating-point format used by the vision file. The two files do different jobs. The matching projector matters even if another model's projector has the same output width.

### Create the model directory and download both files

Allow at least 22 GiB of free disk space. Run these commands from the Strata checkout. Bash expands `$PWD` to the current directory. Keep using the same shell so the variables remain available.

```bash
ORNITH_PREP="$PWD/models/ornith-1.5-35b-a3b"
mkdir -p -- "$ORNITH_PREP"
df -h "$ORNITH_PREP"
```

The following command downloads only the model and its matching projector. The revision selects the files listed in [Strata's installer](https://github.com/dlaszlo/strata/blob/main/terminal/setup.py). If you already have both files, skip to the checks and set the variables there to their actual locations.

```bash
uvx --from huggingface-hub hf download ornith-ai/Ornith-1.5-35B-A3B-GGUF \
  Ornith-1.5-35B-Q4_K_M.gguf \
  mmproj-Ornith-1.5-35B-BF16.gguf \
  --revision 12393612fd4f730ff5aadc23e9b8f9648aa49ceb \
  --local-dir "${ORNITH_PREP:?Choose the model directory}"
```

## Check the contents

```bash
ORNITH_MODEL="$ORNITH_PREP/Ornith-1.5-35B-Q4_K_M.gguf"
VISION_FILE="$ORNITH_PREP/mmproj-Ornith-1.5-35B-BF16.gguf"
stat -c '%s %n' "$ORNITH_MODEL" "$VISION_FILE"
printf '%s  %s\n' \
  42739874cc2ccfdb8523b23fbe52e29b2a7555c8176737ca9ca0b5d59859d41f "$ORNITH_MODEL" \
  1921a36a85aee56cd2abd27f46701802c9d85a33474792e600df6c3b282a135d "$VISION_FILE" |
  sha256sum -c -
```

Both files should report `OK`. If either fails, check the filename, revision and byte count before proceeding. The expected digests are also in the `ORNITH_FILES` table.

## Extract the tokenizer

The server translates text into token IDs before sending it to the engine. A tokenizer defines the vocabulary, the rules for joining pieces and the special IDs used by the model. The chat template describes how turns in a conversation become a single prompt.

The [tokenizer tool](https://github.com/dlaszlo/strata/blob/main/terminal/tools/strata_tokenizer.py) reads that data from the language GGUF. Give it a parent directory. It creates a `tokenizer/` subdirectory there. Check for an existing export before running it.

```bash
if test -e "$ORNITH_PREP/tokenizer"; then
  echo 'An export already exists. Inspect it before replacing it.'
else
  terminal/.venv/bin/python terminal/tools/strata_tokenizer.py \
    --gguf "${ORNITH_MODEL:?Set ORNITH_MODEL}" \
    --out "${ORNITH_PREP:?Set ORNITH_PREP}" --check
fi
ls -lh "$ORNITH_PREP/tokenizer"
```

The language weights stay in the GGUF. The reference export had 248,320 vocabulary entries and 247,587 merge rules. Its `--check` result was `round trip: 16 strings, 0 failed`. A round trip encodes a string, decodes the resulting IDs and checks the original text came back exactly. This catches problems with whitespace, Unicode and punctuation.

## How a picture reaches Ornith

The image reader uses the encoder and projector inside `mmproj` to turn patches of the image into vectors. The engine receives those vectors at image positions in the prompt. The text tokenizer alone cannot produce them.

### Test the image reader on its own

A checksum establishes which file you have. To check that the compiled reader can use it, feed it a real PNG. The Strata checkout contains a convenient 128 × 128 icon. Run this from the source root, with `VISION_FILE` set in the previous step. The small test directory must be new.

```bash
(
  set -eu
  work=$(mktemp -d build-cuda/image-test.XXXXXX)
  printf 'ENC %s %s\nQUIT\n' app/desktop/src-tauri/icons/128x128.png "$work/out.sve" |
    build-cuda/vision/bin/strata-vision \
      --mmproj "${VISION_FILE:?Set VISION_FILE first}" --threads 4 --max-tokens 300
  terminal/.venv/bin/python - "$work/out.sve" <<'PY'
import math, struct, sys
from pathlib import Path
data = Path(sys.argv[1]).read_bytes()
magic, count, nx, ny, width = struct.unpack_from("<4s4i", data)
assert magic == b"SVE1" and count == nx * ny > 0 and width == 2048
assert len(data) == 20 + 4 * count * width
values = struct.unpack_from(f"<{count * width}f", data, 20)
assert all(map(math.isfinite, values)) and any(values)
print(f"{nx} x {ny} grid, {count} vectors, {width} values per vector")
PY
  rm -- "$work/out.sve"
  rmdir -- "$work"
)
```

The reader accepts commands on standard input. `ENC` requests an encoding and `QUIT` closes the process. The output starts with a 20-byte header, followed by 32-bit floating-point values. The checks reject an empty grid, invalid numbers and a truncated file. The last two commands remove only the temporary test output after a successful check.

For this PNG, expect `READY 2048 own` followed by `OK 16 4 4` and a time in milliseconds. The 16 vectors form a 4 × 4 grid. The 300-token setting is a ceiling for this test. The actual count depends on the image and the reader settings.

This proves that the CPU reader turns an image into usable rows of numbers. To test the full path later, use the server to send two images with different labels that do not appear in the prompt or filenames. Swap their order and check that the answers follow the images.

## What to keep

After the download and tokenizer export, the [model directory](/localllm/setup/model-files/#where-the-files-go) contains two GGUF files and one generated directory.

```text
~/strata/models/ornith-1.5-35b-a3b/
├── Ornith-1.5-35B-Q4_K_M.gguf
├── mmproj-Ornith-1.5-35B-BF16.gguf
└── tokenizer/
    ├── chat_template.jinja
    ├── merges.txt
    ├── token_type.json
    ├── tokenizer.json
    └── vocab.json
```

- **Language engine** — `--native` points to `ORNITH_MODEL`, the large GGUF. It already includes the MTP weights.
- **Server** — `$ORNITH_PREP/tokenizer/` contains the [text and chat formatting files](/localllm/setup/model-files/#the-tokenizer-files). You can recreate them from the language GGUF.
- **Image reader** — `VISION_FILE` points to the smaller GGUF. Enable `--vision` for the engine and configure the server to use `strata-vision` with this projector.

If you used existing GGUF files in another directory, only `tokenizer/` needs to appear here. Keep the original paths for both GGUF files in your configuration.
