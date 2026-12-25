---
title: "Inkling 2 Mini with Strata weights"
short: Inkling 2 Mini
description: "Select the SQv2-20 language model, check its weights and reuse the vision reader from the Tess setup."
date: 2026-12-23 03:05:00 +0100
step: 9
model: true
permalink: /localllm/setup/inkling/
---

{% include chapter.html %}

Thinking Machines Lab released [Inkling 2 Mini](https://huggingface.co/thinkingmachines/Inkling-2-Mini) as a general-purpose assistant for multilingual conversation, coding, tool use and answering questions about documents and images. It accepts text and images, generates text and supports up to a million tokens of context.

The model has **26.4 billion parameters**. It reuses the middle 12 of its 24 layers three times. This gives 48 layer visits per token and roughly **5.4 billion effective active parameters**, including repeated work on the same weights. The broader training makes Inkling a useful starting point for mixed tasks such as reading a screenshot and explaining the code behind it.

The same `strata-inkling` executable can read the [Tess language GGUF](/localllm/setup/tess/) and an Inkling 2 Mini model packaged for Strata. This chapter uses the SQv2-20 release, which requires no language weight conversion.

This guide uses `build-cuda/q4_lite/src/inkling2/strata-inkling` from the [CUDA build](/localllm/setup/strata/#compile-only-what-you-need). Use one Bash shell for the steps below.

## Choose the files

The [Inkling 2 Mini release](https://huggingface.co/strata-engine/Inkling-2-Mini-Strata/tree/5623ceb47d7a01db827460ce1c23e7818a75661b) contains several builds. The [Strata catalog](https://github.com/dlaszlo/strata/blob/main/terminal/strata_control/inkling_family.py) lists the selected file as `Inkling-2-Mini-SQv2-20.strata`.

| File | Purpose |
| --- | --- |
| `Inkling-2-Mini-SQv2-20.strata` | Language weights, about 18.04 GiB. |
| `Inkling-2-Mini-Vision-v2.strata` | Image reader, about 607 MiB. If you prepared Tess, you already have this file. |
| `tokenizer.json` | The publisher’s full vocabulary and merge rules. Keep this source file separate from the small configuration file that Strata generates under `tokenizer/`. |
| `chat_template.jinja` | Rules for formatting conversation turns. |

## Download the model

Allow about 19 GiB for the model, tokenizer and image reader. Both example server profiles also use the [DFlash2 weights](#dflash2-weights), which add about 944 MiB.

```bash
cd ~/strata
INK_PREP="$PWD/models/inkling-2-mini"
INK_FILE="Inkling-2-Mini-SQv2-20.strata"
INK_VISION_FILE="Inkling-2-Mini-Vision-v2.strata"
INK_REPO="strata-engine/Inkling-2-Mini-Strata"
INK_REV="5623ceb47d7a01db827460ce1c23e7818a75661b"

mkdir -p -- "$INK_PREP"
uvx --from huggingface-hub hf download "$INK_REPO" \
  "$INK_FILE" tokenizer.json chat_template.jinja \
  --revision "$INK_REV" --local-dir "$INK_PREP"
```

```bash
test -f "$INK_PREP/$INK_VISION_FILE" ||
  uvx --from huggingface-hub hf download "$INK_REPO" "$INK_VISION_FILE" \
    --revision "$INK_REV" --local-dir "$INK_PREP"
```

## Verify the four downloads

Check the language weights, shared vision weights, tokenizer and chat template against the [same release](https://huggingface.co/strata-engine/Inkling-2-Mini-Strata/tree/5623ceb47d7a01db827460ce1c23e7818a75661b).

```bash
printf '%s  %s\n' \
  429671f8eb5b50e593856e6eb82ebb7da9d1f07e99b553438b196f72cc86a6d6 "$INK_PREP/$INK_FILE" \
  34a176505276729b58744fc9ee40a5005bbff9a590d8e1f7dbe82baf33ef07d5 "$INK_PREP/$INK_VISION_FILE" \
  7f332727f9a3f093dd452a39cc978e6757627e5dad1b0673aa4e75174f236dd6 "$INK_PREP/tokenizer.json" \
  53a9035f3255945704b5857657cfb00c1165090c0641c4f782a0cbf268cc16dc "$INK_PREP/chat_template.jinja" |
  sha256sum -c -
```

Expect four `OK` lines.

## Inspect the model and the shared image reader

Run the Inkling executable from the [CUDA build](/localllm/setup/strata/#compile-only-what-you-need). The first argument after `--info` is the language model. The `--vision` argument lets the same command check the image reader. Inspect the reader alone to see its output width.

```bash
INK_ENGINE="$PWD/build-cuda/q4_lite/src/inkling2/strata-inkling"

"$INK_ENGINE" --info "$INK_PREP/$INK_FILE" \
  --vision "$INK_PREP/$INK_VISION_FILE"
"$INK_ENGINE" --info "$INK_PREP/$INK_VISION_FILE"
```

Here is the metadata for both files, wrapped for readability.

```text
arch=inkling2_loop format=strata build=SQ-20
layers=24 visits=48 hidden=2304 vocab=200058 experts=128
eos=200006 drafter=dspark images=1 image_pad=200054
parallel=64 spec_opts=1 dspark_f32_widen=1

arch=inkling2_vision layers=23 hidden=1024 out_hidden=2304
patch=20 merge=2 tensors=422 image_pad=200054
```

The [catalog](https://github.com/dlaszlo/strata/blob/main/terminal/strata_control/inkling_family.py) keeps the label `SQ-20` for the newer SQv2-20 layout. The older SQ-20 file has a different layout and digest.

- **Vision.** The engine recognized the reader (`images=1`). It projects image tokens into vectors of width 2,304, matching `hidden=2304`. Token 200054 marks image positions in the prompt.
- **Drafting.** `drafter=dspark` reports what the engine detected during inspection. The [server adapter](https://github.com/dlaszlo/strata/blob/main/terminal/serve/inkling_kind.py) uses DFlash2 for speculative decoding in this setup.
- **Parallel requests.** The [engine](https://github.com/dlaszlo/strata/blob/main/engine/src/inkling2/ink_main.cpp) prints its slot limit here. The number of conversations that fit in memory depends on context length and available hardware.

## Encode the test icon on the CPU and GPU

Tess and Inkling share the same image reader. The [CPU and GPU comparison](/localllm/setup/tess/#build-the-image-encoder-test) covers both. You can run it once with the vision file above if you need to diagnose encoding errors.

## Prepare the server tokenizer

The publisher supplies both inputs to the converter. Use a separate output directory because the input and output share the name `tokenizer.json`.

```bash
INK_TOK="$INK_PREP/tokenizer"

terminal/.venv/bin/python -B terminal/tools/inkling_tokenizer.py \
  --hf-json "$INK_PREP/tokenizer.json" \
  --template "$INK_PREP/chat_template.jinja" \
  --out "$INK_TOK"
```

```text
tokenizer: vocab 200058, merges 424413, pre o200k, specials {'bos': 200028, 'eos': 200006, 'pad': 199999}
```

Check that `vocab` and `eos` match the engine output. `pad=199999` marks text padding, while `image_pad=200054` marks an image position.

## DFlash2 weights

Skip this step only if you plan to [disable drafting](/localllm/setup/server/inkling/#files-and-prerequisites). The [DFlash2 release](https://huggingface.co/incoai/Inkling-2-Mini-DFlash2) calls the BF16 file `model.safetensors`. Strata looks for `dflash2.safetensors` beside the language model. Save it under that name and verify the [catalog digest](https://github.com/dlaszlo/strata/blob/main/terminal/strata_control/inkling_family.py). The engine reads the file directly.

```bash
DRAFT_REV=4f9088ea66c21f2b99ed657d1941c306b03e84d2
DRAFT="$INK_PREP/dflash2.safetensors"
if [ ! -e "$DRAFT" ]; then
  curl -fL --remove-on-error \
    "https://huggingface.co/incoai/Inkling-2-Mini-DFlash2/resolve/$DRAFT_REV/model.safetensors" \
    -o "$DRAFT"
fi
printf '%s  %s\n' \
  217980ab00d116693fa5946df7bbfd967caf5fac1f529afd541fbd470ddb54ee "$DRAFT" |
  sha256sum -c -
```

The digest covers the 989,975,616-byte BF16 file. Strata’s smaller pre-quantized variant has the same local filename but a different digest.

## What to keep

```text
~/strata/models/inkling-2-mini/
├── Inkling-2-Mini-SQv2-20.strata
├── Inkling-2-Mini-Vision-v2.strata
├── chat_template.jinja
├── tokenizer.json
├── dflash2.safetensors
└── tokenizer/
    ├── chat_template.jinja
    ├── merges.txt
    ├── token_type.json
    ├── tokenizer.json
    └── vocab.json
```

The server reads the five generated files under `tokenizer/`. Keep the original JSON and Jinja files at the top level if you want to repeat the conversion.

## Start the server

Continue with the [server configuration for Inkling 2 Mini](/localllm/setup/server/inkling/).
