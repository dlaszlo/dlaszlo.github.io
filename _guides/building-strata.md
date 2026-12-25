---
title: "Building Strata from source with CUDA"
description: "Choose between the official release and the fork, then build the engines and CPU image reader on Ubuntu 26.04."
date: 2026-12-22 15:00:00 +0100
step: 3
short: Building Strata
permalink: /localllm/setup/strata/
---

{% include chapter.html %}

Several model families share [executables](#what-gets-built), so the build targets depend on which models you plan to use. You can compile them before downloading the weights.

## Why I use a Strata fork

[Official Strata](https://github.com/Niko1221/Strata) supports Pi for chat and tool calls through its OpenAI-compatible API. For a model supported by the official release, its standard installation and [Pi’s custom provider settings](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/models.md) are sufficient for this use. The client can connect directly to Strata or through llama-swap.

I maintain [a fork](https://github.com/dlaszlo/strata) to tune how the engines use a 16 GB GPU, an 8 GB GPU and system RAM, and to save work when an agent returns to a model. I also wanted to try Comet 60B, so I added a [dedicated Comet engine](https://github.com/dlaszlo/strata/tree/main/engine/src/comet). Use the fork for the `strata-comet` build and the managed checkpoint examples below.

### What changed on this desktop?

These measurements compare optional settings on the [reference desktop](/localllm/introduction/#hardware-used-for-this-guide). Each row compares two configurations on the same input and engine build. Follow a model link for its settings and trade-offs. The figures come from development builds and do not compare the fork against official Strata.

| Model | Change tested | Result |
|---|---|---|
| [Qwen4](/localllm/setup/server/qwen4/#performance-tuning) | Size transfer buffers for weights streamed to the GPU. 130,935 input tokens. | 19.52 → 18.44 s |
| [Inkling 2 Mini](/localllm/setup/server/inkling/#performance-tuning) | Combine attention operations during prompt processing. 248,969 input tokens. | 306 → 175 s |
| [Tess 4.5](/localllm/setup/server/tess/#performance-tuning) | Same option in the shared Inkling engine. 248,969 input tokens. | 350 → 243 s |
| [Hy4-Flash](/localllm/setup/server/hy4/#performance-tuning) | Process eight prompt chunks at a time through each layer. 130,933 input tokens. | 219 → 131 s |
| [Inkling 2 Mini](/localllm/setup/server/inkling/#performance-tuning) | Keep DFlash2 active when its cache fits on the GPU. SQL task with a reused prompt. | 59.1 → 91.1 tokens/s |
| [Comet 60B](/localllm/setup/server/comet/#performance-tuning) | Batch expert work, replay draft state and adjust both GPU cache budgets. 2,048 output tokens. | 38.1 → 39.8 tokens/s |

**Seconds** measure time to the first token with the model already loaded. **Tokens/s** measure subsequent generation. On the long Inkling and Tess tests, faster prompt processing barely changed generation speed. Both models produced different answers, and I haven’t evaluated their relative quality. Comet showed no clear gain on a shorter test.

### What survives a model switch?

When a model returns to memory, processing a long conversation again can take longer than loading the weights. The fork adds managed checkpoints for all eight models in this guide. The [checkpoint chapter](/localllm/setup/checkpoints/) compares the available options and shows how much prefill time Nano saved in one test.

## What gets built?

Qwen4 and Ornith use different model dimensions, but both builds produce an executable named `strata`. Separate build directories let them coexist. The [first build](#configure-the-first-build) includes the standalone engines listed under `q4_lite/`. The [second build](#build-the-second-geometry-for-ornith) covers Ornith and Hy4. Only Ornith and Qwen4 need the [separate CPU image reader](#build-the-image-reader-once). Finish with the [Python tools](#python-tools-for-the-next-steps) for any model.

CMake generates the build plan. Ninja runs the C++ and CUDA compilers and links the resulting objects into executables.

| If you want to run | Build these targets | Use this output under `build-cuda/` |
|---|---|---|
| Qwen4 35B A3B | `strata` with `q4_lite` | `q4_lite/strata` |
| Ornith 1.5 | `strata` with `flash_next` | `flash_next/strata` |
| Pictures with Ornith or Qwen4 | `strata-vision` | `vision/bin/strata-vision` |
| Nano | `strata-nemochonk` | `q4_lite/nemochonk/strata-nemochonk` |
| Tess and Inkling 2 Mini | `strata-inkling` | `q4_lite/src/inkling2/strata-inkling` |
| Comet and Muse Glimmer | `strata-comet` and `strata-glimmer` | Separate programs in `q4_lite/` |
| Hy4 | `strata-hy4` | `flash_next/strata-hy4` in the example below |

**Geometry** means dimensions that certain kernels use at compile time. For example, the [Qwen4 geometry](https://github.com/dlaszlo/strata/blob/main/engine/include/strata/core/geometries/q4_lite.hpp) describes 40 main layers, a hidden width of 2048 and 16 attention heads. The name `q4_lite` selects those dimensions. A label like `Q4_K_M` on a GGUF file describes how the weights are stored. These are separate decisions.

The other executables have their own model support. Tess and Inkling share one binary and load different weights. The standalone `strata-q36` also provides an entry point for Ornith. This guide uses the main Flash-Next executable so that the later configuration has one unambiguous path.

## Start with the toolchain

These examples target **Ubuntu 26.04 on x86-64**, Bash, GCC 13 and CUDA Toolkit 13.3. You need a working NVIDIA driver for the GPU engines. Start by identifying your Ubuntu release, CPU architecture and the compute capability of each GPU you plan to use.

```bash
lsb_release -ds
dpkg --print-architecture
nvidia-smi --query-gpu=name,compute_cap,memory.total --format=csv
```

If `lsb_release` is missing, install `lsb-release` with APT. The Ubuntu package source below is for **26.04 on amd64**. For a different release, use the matching instructions in the [NVIDIA Linux installation guide](https://docs.nvidia.com/cuda/cuda-installation-guide-linux/). If the driver cannot see a card, fix that before compiling.

```bash
sudo apt update
sudo apt install git ca-certificates curl jq openssl build-essential cmake ninja-build \
  gcc-13 g++-13 binutils pkg-config libzstd-dev python3 python3-venv pipx
type -a cmake ninja gcc-13 g++-13
```

The `ninja-build` package provides `ninja`. Later chapters use `curl` to send requests, `jq` to read JSON and `openssl` to generate a LAN key.

### Get the source

Clone [the Strata fork used in this series](https://github.com/dlaszlo/strata) into `~/strata`. You can run this command from any directory. Skip it if you already have the checkout.

```bash
git clone https://github.com/dlaszlo/strata.git ~/strata
```

Start each new terminal session in the checkout. If you chose a different directory, change the `cd` command here and at the start of each chapter. The remaining commands use relative paths or derive them from `$PWD`, the current directory.

```bash
cd ~/strata
git status -sb
ls engine/CMakeLists.txt terminal/serve/server.py terminal/tools/vision/CMakeLists.txt
```

### Select the CUDA compiler deliberately

`nvidia-smi` describes the driver. `nvcc --version` identifies the compiler selected by your shell. If you have several toolkits, the first `nvcc` in `PATH` may belong to an older version.

```bash
apt-cache policy cuda-toolkit-13-3
```

If APT lists 13.3 as installed, go to [Select the installed toolkit](#select-the-installed-toolkit). If it lists a candidate, go to [Install the toolkit](#install-the-toolkit). Otherwise, add NVIDIA’s Ubuntu 26.04 repository.

```bash
mkdir -p build-cuda
curl -4 -fL --retry 2 -o build-cuda/cuda-keyring.deb \
  https://developer.download.nvidia.com/compute/cuda/repos/ubuntu2604/x86_64/cuda-keyring_1.1-1_all.deb
echo 'f7f474b5f6a4adf987aa587920df00e713285958ef6a913dda1945a544a3099e  build-cuda/cuda-keyring.deb' | sha256sum -c -
dpkg-deb -c build-cuda/cuda-keyring.deb
```

The expected digest comes from [NVIDIA's package index](https://developer.download.nvidia.com/compute/cuda/repos/ubuntu2604/x86_64/Packages.gz). Continue only if `sha256sum` reports `OK`.

```bash
sudo dpkg -i build-cuda/cuda-keyring.deb
sudo apt update
apt-cache policy cuda-toolkit-13-3
```

### Install the toolkit

```bash
apt-get -s install cuda-toolkit-13-3
```

This simulates installation. Review the proposed packages and disk space before installing the versioned toolkit.

```bash
sudo apt install cuda-toolkit-13-3
dpkg-query -W cuda-toolkit-13-3 cuda-nvcc-13-3
```

### Select the installed toolkit

`dpkg-query -L` lists the files in the compiler package. Bash removes the `/bin/nvcc` suffix to get the toolkit root.

```bash
nvcc_file=$(dpkg-query -L cuda-nvcc-13-3 | grep '/bin/nvcc$')
export CUDA_HOME="${nvcc_file%/bin/nvcc}"
export PATH="$CUDA_HOME/bin:$PATH"
command -v nvcc
nvcc --version
```

Check that the path matches the package and that the version is 13.3. These exports last for this shell. CMake caches the compiler in each build directory. If you have an older build, give the new configuration a fresh directory.

## Configure the first build

The [engine CMake project](https://github.com/dlaszlo/strata/blob/main/engine/CMakeLists.txt) exposes multiple independent targets. You can choose which ones to compile when you run Ninja.

### Choose the GPU architecture

Read the `compute_cap` column from `nvidia-smi` above. For example, compute capability `8.9` becomes `89`. Replace `89` below with the value for your GPU. Check the [NVIDIA GPU table](https://developer.nvidia.com/cuda-gpus) if the column is missing.

```bash
CUDA_ARCH=89
nvcc --list-gpu-code | grep -Fx "sm_$CUDA_ARCH"
```

For `89`, the compiler should list `sm_89`. Continue only if it lists your target. The variable `CUDA_ARCH` remains set for both builds in this shell. Individual engines may have further hardware requirements. These examples target one architecture. A single build also covers multiple cards with that same architecture. For cards with different architectures, check the selected engine's multi-GPU support before building.

### Generate the Ninja files

This build covers Qwen4, Nano, Inkling, Tess, Comet and Muse. For Ornith and Hy4, use the [second build](#build-the-second-geometry-for-ornith) with the same `CUDA_ARCH`.

```bash
cmake -S engine -B build-cuda/q4_lite -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_C_COMPILER=gcc-13 -DCMAKE_CXX_COMPILER=g++-13 \
  -DCMAKE_CUDA_HOST_COMPILER="$(command -v g++-13)" \
  -DCMAKE_CUDA_COMPILER="$CUDA_HOME/bin/nvcc" -DCUDAToolkit_ROOT="$CUDA_HOME" \
  -DCMAKE_CUDA_ARCHITECTURES="${CUDA_ARCH:?Choose a CUDA architecture}" \
  -DCMAKE_BUILD_WITH_INSTALL_RPATH=ON -DCMAKE_INSTALL_RPATH='$ORIGIN' \
  -DCMAKE_INSTALL_RPATH_USE_LINK_PATH=OFF \
  -DCMAKE_C_FLAGS="-ffile-prefix-map=$PWD/engine=engine" \
  -DCMAKE_CXX_FLAGS="-ffile-prefix-map=$PWD/engine=engine" \
  -DCMAKE_CUDA_FLAGS="-Xcompiler=-ffile-prefix-map=$PWD/engine=engine" \
  -DSTRATA_ENABLE_CUDA=ON -DSTRATA_GEOMETRY=q4_lite \
  -DSTRATA_BUILD_NEMOCHONK=ON -DSTRATA_BUILD_GLIMMER=ON \
  -DSTRATA_BUILD_COMET=ON -DSTRATA_BUILD_INKLING2=ON \
  -DSTRATA_BUILD_TESTS=OFF
```

- `-S` points to the source. `-B` keeps generated files and the compiler cache in a separate directory. `-G Ninja` selects the build tool.
- `Release` requests optimized code. GCC and G++ handle CPU code. `nvcc` uses the selected host compiler for the CPU portions of CUDA sources.
- The single quotes around `$ORIGIN` preserve the dollar sign for the Linux loader. This allows adjacent libraries to be found after moving a binary. System libraries still need to be installed.
- The prefix maps shorten source paths embedded in compiled code. Regenerate CMake's working directories if you move the checkout.
- The `STRATA_BUILD_*` switches make the other engines available. This run omits the full test suite.

Look for `Configuring done` and `Generating done`.

## Compile only what you need

For Qwen4 alone, run `ninja -C build-cuda/q4_lite -j 3 strata`. For the wider set of CUDA engines, run the following command instead.

```bash
ninja -C build-cuda/q4_lite -j 3 \
  strata \
  strata-inkling strata-comet strata-nemochonk strata-glimmer
```

`-j 3` limits concurrent build jobs. Reduce it to one if memory is tight. The `Building` lines correspond to compilation. The `Linking` lines assemble the executable from the resulting objects and libraries.

If a build stops, find the first `FAILED:` line and the compiler diagnostic following it. Once fixed, repeat the same command. Ninja can reuse the completed work.

## Build the second geometry for Ornith

Use `build-cuda/flash_next` for Ornith and leave `build-cuda/q4_lite` in place.

```bash
cmake -S engine -B build-cuda/flash_next -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_C_COMPILER=gcc-13 -DCMAKE_CXX_COMPILER=g++-13 \
  -DCMAKE_CUDA_HOST_COMPILER="$(command -v g++-13)" \
  -DCMAKE_CUDA_COMPILER="$CUDA_HOME/bin/nvcc" -DCUDAToolkit_ROOT="$CUDA_HOME" \
  -DCMAKE_CUDA_ARCHITECTURES="${CUDA_ARCH:?Choose a CUDA architecture}" \
  -DCMAKE_BUILD_WITH_INSTALL_RPATH=ON -DCMAKE_INSTALL_RPATH='$ORIGIN' \
  -DCMAKE_INSTALL_RPATH_USE_LINK_PATH=OFF \
  -DCMAKE_C_FLAGS="-ffile-prefix-map=$PWD/engine=engine" \
  -DCMAKE_CXX_FLAGS="-ffile-prefix-map=$PWD/engine=engine" \
  -DCMAKE_CUDA_FLAGS="-Xcompiler=-ffile-prefix-map=$PWD/engine=engine" \
  -DSTRATA_ENABLE_CUDA=ON -DSTRATA_GEOMETRY=flash_next \
  -DSTRATA_BUILD_HY4=ON -DSTRATA_BUILD_TESTS=OFF
```

```bash
ninja -C build-cuda/flash_next -j 3 strata strata-hy4
```

Omit `strata-hy4` if you only need Ornith. Hy4 is a standalone executable with its own model dimensions. The Hy4 server profiles use the copy in `build-cuda/flash_next/`.

## Build the image reader once

Ornith and Qwen4 use the same CPU reader with different vision weights. It is a separate CMake project under [terminal/tools/vision](https://github.com/dlaszlo/strata/tree/main/terminal/tools/vision). CPU image encoding leaves GPU memory available for the language model. The portable x86-64 build assumes AVX2.

```bash
cmake -S terminal/tools/vision -B build-cuda/vision -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_C_COMPILER=gcc-13 -DCMAKE_CXX_COMPILER=g++-13 \
  -DCMAKE_C_FLAGS="-ffile-prefix-map=$PWD/terminal/tools/vision=vision" \
  -DCMAKE_CXX_FLAGS="-ffile-prefix-map=$PWD/terminal/tools/vision=vision" \
  -DSTRATA_VISION_CUDA=OFF -DSTRATA_PORTABLE=ON
ninja -C build-cuda/vision -j 3 strata-vision
```

Turning CUDA off here affects this reader alone.

## Check the result before loading weights

Run the lines for the targets you built. The engine's own version can differ from the application release. The geometry is the useful check here.

```bash
./build-cuda/q4_lite/strata --version
./build-cuda/q4_lite/strata --geometry
./build-cuda/q4_lite/strata --families
./build-cuda/flash_next/strata --geometry
test -x build-cuda/vision/bin/strata-vision && echo 'Image reader found'
```

Expect `q4_lite` and `flash_next` respectively. The families reported by one program describe that executable alone. To check the runtime library search paths of the programs you built yourself, use the following loop.

```bash
for exe in build-cuda/q4_lite/strata build-cuda/flash_next/strata \
           build-cuda/vision/bin/strata-vision \
           build-cuda/q4_lite/nemochonk/strata-nemochonk \
           build-cuda/q4_lite/src/inkling2/strata-inkling \
           build-cuda/q4_lite/strata-comet \
           build-cuda/q4_lite/strata-glimmer \
           build-cuda/flash_next/strata-hy4; do
  test -x "$exe" || continue
  printf '\n%s\n' "$exe"
  readelf -d "$exe" | grep -E 'RUNPATH|RPATH'
  ldd "$exe"
done
```

For the two main builds, look for `$ORIGIN` in the runtime path. The CPU reader may have no runtime path entry. If `ldd` prints `not found`, resolve the named dependency before starting the server. These checks cover compilation and linking. You still need the model-specific weights and an inference test.

## Python tools for the next steps

The model guides use `uvx` to run the Hugging Face CLI and `uv` to manage the Python environment. If you already have both, skip the first block.

```bash
pipx install uv
pipx ensurepath
export PATH="$(pipx environment --value PIPX_BIN_DIR):$PATH"
```

Return to the repository root and create the environment once. If `terminal/.venv` already exists, inspect its Python version before reusing it and skip the creation line.

```bash
cd ~/strata
uv --version
uvx --version
uv venv --relocatable --python "$(command -v python3)" terminal/.venv
terminal/.venv/bin/python --version
uv pip install --python terminal/.venv/bin/python -r terminal/requirements.txt
uv pip check --python terminal/.venv/bin/python
```

The explicit Python path keeps the packages separate from the system Python. The model tools use NumPy and Strata's own GGUF reader. The same requirements file includes the server's template and image libraries.

## Before you download weights

[Read the model file guide](/localllm/setup/model-files/) to choose the files for your engine.
