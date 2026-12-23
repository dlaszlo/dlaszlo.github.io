---
title: "Building Strata from source with CUDA"
description: "Which binary runs which model? Build two Strata geometries and a CPU image reader side by side on Ubuntu 26.04."
date: 2026-12-22 15:00:00 +0100
step: 2
short: Building Strata
permalink: /localllm/setup/strata/
image:
  path: /assets/img/strata.svg
  alt: "Three build targets branching from one source tree"
---

{% include chapter.html %}

A single Strata checkout can produce two executables with exactly the same name. The difference is inside them. Qwen4 and Ornith use different model dimensions, so building one over the other would leave you with the wrong executable for one of the models.

This guide builds both side by side, plus a shared CPU image reader. By the end you can check each program before downloading any weights. You can also build just the programs for one model.

**Choose your path.** For Qwen4, follow the first build and skip the second geometry. For Ornith alone, complete the toolchain and GPU architecture steps, then jump to [the second geometry](#build-the-second-geometry-for-ornith). Both paths finish with the image reader and Python tools.

## What gets built?

When a chat client sends a request, a Python server turns text into token IDs and passes them to a native process. The process opens the weights and runs the model. For pictures, a separate reader turns pixels into vectors that the language model can use.

There are three jobs here. CMake writes a build plan. Ninja follows it, invoking the C++ and CUDA compilers and linking the results. Later, the model preparation tools arrange the downloaded data for those programs. Changing a model file usually leaves the executable alone.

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
apt-cache policy cuda-toolkit-13-3
nvidia-smi --query-gpu=name,compute_cap,memory.total --format=csv
```

The first two lines should identify your Ubuntu release and package architecture. If `lsb_release` is missing, install `lsb-release` with APT. The Ubuntu package source below is for **26.04 on amd64**. For a different release, use the matching instructions in the [NVIDIA Linux installation guide](https://docs.nvidia.com/cuda/cuda-installation-guide-linux/). If the driver cannot see a card, fix that before compiling.

```bash
sudo apt update
sudo apt install git ca-certificates curl build-essential cmake ninja-build \
  gcc-13 g++-13 binutils pkg-config libzstd-dev python3 python3-venv pipx
type -a cmake ninja gcc-13 g++-13 nvcc
```

The package `ninja-build` installs the command `ninja`. The last line can report a missing `nvcc` if you haven't installed a CUDA toolkit yet.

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

`nvidia-smi` describes the driver. `nvcc --version` tells you which toolkit compiler the shell will start. If more than one toolkit is installed, an older compiler can still come first in `PATH`. Check the compiler again after selecting the toolkit.

If 13.3 is already installed, skip to **Select the installed toolkit**. If `apt-cache policy cuda-toolkit-13-3` already shows a candidate, skip the keyring step. Otherwise, on the Ubuntu release above, download the keyring into the build directory.

```bash
mkdir -p build-cuda
curl -4 -fL --retry 2 -o build-cuda/cuda-keyring.deb \
  https://developer.download.nvidia.com/compute/cuda/repos/ubuntu2604/x86_64/cuda-keyring_1.1-1_all.deb
echo 'f7f474b5f6a4adf987aa587920df00e713285958ef6a913dda1945a544a3099e  build-cuda/cuda-keyring.deb' | sha256sum -c -
dpkg-deb -c build-cuda/cuda-keyring.deb
```

Check the hash against [NVIDIA's package index](https://developer.download.nvidia.com/compute/cuda/repos/ubuntu2604/x86_64/Packages.gz). Stop if verification fails. Once verified, install the keyring and refresh the local package list.

```bash
sudo dpkg -i build-cuda/cuda-keyring.deb
sudo apt update
apt-cache policy cuda-toolkit-13-3
apt-get -s install cuda-toolkit-13-3
```

The last command simulates installation. Check the disk space and any proposed driver changes. The versioned toolkit package keeps the toolkit installation separate from driver selection.

```bash
sudo apt install cuda-toolkit-13-3
dpkg-query -W cuda-toolkit-13-3 cuda-nvcc-13-3
dpkg-query -L cuda-nvcc-13-3 | grep '/bin/nvcc$'
type -a nvcc
nvcc --version
```

### Select the installed toolkit

`dpkg-query -L` lists package files. Expect exactly one line ending in `/bin/nvcc`. The Bash expression below removes that suffix to find the toolkit root.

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

Read the `compute_cap` column from `nvidia-smi` above. For example, compute capability `8.9` becomes `89`. Use the architecture of the GPU that will run the engine. Check the [NVIDIA GPU table](https://developer.nvidia.com/cuda-gpus) if the column is missing.

```bash
read -r -p 'CUDA architecture for the target GPU (digits, e.g. 89): ' CUDA_ARCH
nvcc --list-gpu-code | grep -Fx "sm_$CUDA_ARCH"
```

Continue only if the compiler prints the target you entered. That confirms compiler support. The variable `CUDA_ARCH` remains set for both builds in this shell. Individual engines may have further hardware requirements. These examples target one architecture. A single build also covers multiple cards with that same architecture. For cards with different architectures, check the selected engine's multi-GPU support before building.

### Generate the Ninja files

The configuration below enables the wider set of engines so that you can build additional ones later. `LING32_CUDA_ARCH` controls a separate target and receives the same architecture value.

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
  -DSTRATA_BUILD_HY4=ON -DSTRATA_BUILD_HY4_FLASH=ON \
  -DSTRATA_BUILD_LING32=ON -DLING32_CUDA=ON -DLING32_CUDA_ARCH="$CUDA_ARCH" \
  -DSTRATA_BUILD_TESTS=OFF
```

- `-S` points to the source. `-B` keeps generated files and the compiler cache in a separate directory. `-G Ninja` selects the build tool.
- `Release` requests optimized code. GCC and G++ handle CPU code. `nvcc` uses the selected host compiler for the CPU portions of CUDA sources.
- The single quotes around `$ORIGIN` preserve the dollar sign for the Linux loader. This allows adjacent libraries to be found after moving a binary. System libraries still need to be installed.
- The prefix maps shorten source paths embedded in compiled code. Regenerate CMake's working directories if you move the checkout.
- The `STRATA_BUILD_*` switches make the other engines available. This run omits the full test suite.

Look for `Configuring done` and `Generating done`. You can inspect the plan before spending time compiling.

```bash
ninja -C build-cuda/q4_lite -t targets all | grep 'EXECUTABLE_LINKER__strata' | cut -d: -f1
```

An empty filtered list can mean a different CMake rule name. Try `ninja -C build-cuda/q4_lite -t targets all` without the filter.

## Compile only what you need

For Qwen4 with the CPU image reader, run `ninja -C build-cuda/q4_lite -j 3 strata`. Build the image reader in its own step below. To compile the wider set of engines in one pass, use this command instead. No model weights are required.

```bash
ninja -C build-cuda/q4_lite -j 3 \
  strata strata-q36 strata-hy4 strata-ling32 \
  strata-inkling strata-comet strata-nemochonk strata-glimmer
```

`-j 3` limits concurrent build jobs. Reduce it to one if memory is tight. The `Building` lines correspond to compilation. The `Linking` lines assemble the executable from the resulting objects and libraries.

If a build stops, find the first `FAILED:` line and the compiler diagnostic following it. Once fixed, repeat the same command. Ninja can reuse the completed work.

## Build the second geometry for Ornith

Keep the first directory. Changing the geometry in place would leave you with just one executable named `strata`. Giving the second build its own directory makes both available at once.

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

You can omit `strata-hy4` if you only need Ornith. If you already built Hy4 in the first directory, you can use that copy. The Hy4 executable handles its own model dimensions.

## Build the image reader once

Both model guides use the same CPU reader with different vision weights. It is a separate CMake project under [terminal/tools/vision](https://github.com/dlaszlo/strata/tree/main/terminal/tools/vision). CPU image encoding leaves GPU memory available for the language model. The portable x86-64 build assumes AVX2.

```bash
cmake -S terminal/tools/vision -B build-cuda/vision -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_C_COMPILER=gcc-13 -DCMAKE_CXX_COMPILER=g++-13 \
  -DCMAKE_C_FLAGS="-ffile-prefix-map=$PWD/terminal/tools/vision=vision" \
  -DCMAKE_CXX_FLAGS="-ffile-prefix-map=$PWD/terminal/tools/vision=vision" \
  -DSTRATA_VISION_CUDA=OFF -DSTRATA_PORTABLE=ON
ninja -C build-cuda/vision -n strata-vision
ninja -C build-cuda/vision -j 3 strata-vision
```

The `-n` line previews the jobs. The next one runs them. Turning CUDA off here affects this reader alone.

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
           build-cuda/vision/bin/strata-vision; do
  test -x "$exe" || continue
  printf '\n%s\n' "$exe"
  readelf -d "$exe" | grep -E 'RUNPATH|RPATH'
  ldd "$exe"
done
```

For the two main builds, look for `$ORIGIN` in the runtime path. The CPU reader may have no runtime path entry. If `ldd` prints `not found`, resolve the named dependency before starting the server. These checks cover compilation and linking. You still need the model-specific weights and an inference test.

## Python tools for the next steps

The model guides use `uvx` to run the Hugging Face CLI and `uv` to create the Strata Python environment. If you already have both, skip the first block. Otherwise, with `pipx` installed above, run these once and reopen your shell if the path changed.

```bash
pipx install uv
pipx ensurepath
export PATH="$(pipx environment --value PIPX_BIN_DIR):$PATH"
```

From the repository root, create the environment once. If `terminal/.venv` already exists, inspect its Python version before reusing it and skip the creation line.

```bash
uv --version
uvx --version
uv venv --relocatable --python "$(command -v python3)" terminal/.venv
terminal/.venv/bin/python --version
uv pip install --python terminal/.venv/bin/python -r terminal/requirements.txt
uv pip check --python terminal/.venv/bin/python
```

The explicit Python path keeps the packages separate from the system Python. The model tools use NumPy and Strata's own GGUF reader. The same requirements file includes the server's template and image libraries.

## Before you download weights

You now have a way to run a model and read a picture. The next decision is which files to give those programs. [Read the model file guide](/localllm/setup/model-files/) to see why a single release can include dozens of downloads, and why you may only need two.
