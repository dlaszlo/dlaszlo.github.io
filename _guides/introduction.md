---
title: "Introduction"
short: Introduction
description: "Why run a coding assistant locally? Model capabilities, hardware limits and the design of a desktop setup."
date: 2026-12-23 00:25:00 +0100
step: 1
permalink: /localllm/introduction/
---

{% include chapter.html %}

A local coding assistant runs a language model on hardware you control. A single request can include source files, stack traces, terminal output and screenshots. Keeping that data on your machine is one reason to run the model locally. Another is being able to keep a version that works well for your projects.

This guide starts from a clean Ubuntu installation. It explains how to choose an inference runtime, build the engines and prepare models for text and image input. The longer-term goal is to support several coding agents on one desktop.

Throughout this guide, `~/strata` is the project directory. In Bash, `~` expands to your home directory. We build the programs in `build-cuda/` and keep each model in a separate directory under `models/`. The [directory map](/localllm/setup/model-files/#where-the-files-go) shows how the pieces fit together.

## Local inference and privacy

A **large language model** (LLM) processes a sequence of **tokens**, which can represent words, parts of words, punctuation or whitespace. Its **weights** are the numbers it learned during training. Using those weights to predict new tokens is called **inference**.

Local inference keeps the model computation on your machine. Check the rest of the system separately. A web search tool sends queries to a third party, an extension may log prompts and a client with a cloud fallback may forward a conversation if the local server fails. For private work, verify which endpoints the client uses, where it stores history and which tools have network access.

## Keeping quality predictable over time

A hosted coding assistant can behave differently even when your code and client configuration stay the same. Depending on the service, the provider can change the model, inference settings, runtime environment or usage restrictions without asking you to approve each change. For example, [Anthropic’s December 2026 announcement](https://www.anthropic.com/news/expanding-safeguards-ai-research) describes how some requests involving language model pretraining can fall back to an earlier model.

With an **open-weight model**, you can download the weights and keep a specific release under its license. Once you have a setup that works well, keep the exact model files, pin the engine and library versions, and save the prompt template and generation settings. You decide when to change any of them.

For example, keep a small set of code reviews with known defects. Before upgrading the engine, run both versions on the same inputs and compare how often each finds the defects and how many false alarms it raises. Individual answers can vary even with the same settings. Keeping the working setup gives you a baseline for measuring quality over time and a version to roll back to if quality drops.

## How close are local models to the frontier?

One way to measure the gap is to ask when a proprietary model first reached the score of a model whose weights you can download today. [Sebastian Raschka’s December 2026 comparison](https://sebastianraschka.com/llm-architecture-gallery/open-weight-gap/) uses the Artificial Analysis Progress Index v1. The table shows the first proprietary model to match or exceed each score. All dates are in 2026.

| Open weights released | Score | First proprietary match | Gap at release |
|---|---:|---|---:|
| Qwen4 35B A3B, Dec 3 | 305.0 | GPT-5.4, Mar 5 | 273 days |
| Mistral 5 Nano, Dec 17 | 323.8 | Claude Fable 5, Jun 9 | 191 days |
| Muse Glimmer 1.5, Dec 18 | 323.6 | Claude Fable 5, Jun 9 | 192 days |

For these three releases, the gap was roughly **six to nine months** on this index. The scores describe the evaluated models. They do not predict how a model running on your own hardware will handle a large repository, choose tools or interpret a screenshot. For a coding assistant, I would also compare how often it produces a patch that passes the project's tests, how much intervention it needs and how long the whole task takes.

## What fits on consumer hardware?

Start by estimating how much memory the weights need. Storing 35 billion parameters at 16 bits apiece takes about 70 GB. At four bits apiece the raw calculation drops to 17.5 GB. **Quantization** reduces the number of bits used to store weights. Real files also contain scaling factors, metadata and some tensors stored at higher precision.

For example, the [Ornith language model in this guide](/localllm/setup/ornith/) occupies about 20.2 GiB. Even the weights alone exceed the memory of a 16 GiB graphics card. The engine also needs working memory and a cache for the conversation. Depending on the engine, you can choose a smaller model, split the work across GPUs or keep some weights in system RAM at a cost in speed.

[Meta describes Muse Glimmer 1.5](https://research.meta.ai/blog/muse-glimmer-1-5) as a 30B model that can run on a single consumer GPU. Whether local inference saves you money depends on the hardware you already own, electricity costs and how often you use it. Measure the time to complete a typical task before buying more memory or a faster card.

## Choosing an inference runtime

An inference runtime loads the model and executes it on the available hardware. The right choice depends on how much control you need over that process.

| Starting point | When it makes sense |
|---|---|
| [LM Studio](https://lmstudio.ai/docs/app) | You want to browse models, try a chat in a desktop app and inspect settings visually. |
| [Ollama](https://docs.ollama.com/quickstart) | You want a short command-line path to running a supported model and using a local API. |
| [llama.cpp](https://github.com/ggml-org/llama.cpp) | You have a compatible GGUF file and want direct control over CPU and GPU placement, context and the server. |
| [vLLM](https://docs.vllm.ai/en/latest/getting_started/quickstart/) | You are evaluating a server for multiple concurrent requests on supported hardware. |
| [Strata](https://github.com/dlaszlo/strata) | You want to build model-specific engines, inspect how weights are prepared and choose how to distribute inference work. |

Check support for the exact architecture, weight format, vision components and hardware before choosing a runtime. A model that works in one engine may need different files in another.

## Requirements for agentic development

The goal is to use a local coding assistant for everyday work in existing repositories. In an **agentic workflow**, the assistant can inspect the code, propose a change, edit files, run tests and use the results to decide what to do next.

The [reference desktop](#hardware-used-for-this-guide) has 64 GB of system memory and two GPUs with 16 GB and 8 GB of VRAM. Given the size of the selected models and the memory needed for long conversations, I budget for **one large language model at a time**. The agents take turns.

- **Start in any repository.** Launch the assistant from the project directory without adding configuration files or scripts to the project.
- **Delegate when useful.** Let one agent handle a small fix. For a larger change, let it ask another agent to implement or review part of the work. Two agents can use the same model with separate conversations.
- **Switch models without losing the task.** Unload the current model before loading the next one. Keep each agent’s history and reuse previously processed context when the engine supports it.
- **Verify changes.** Give agents access to the files and commands they need, with separate permissions for reading, editing and running tests. A reviewer can work with read-only access and use a vision-capable model to inspect screenshots.

### Agent roles

Start with one general-purpose agent. Split the work when a separate conversation, a different model or a narrower set of permissions would help.

| Role | Responsibility | What it returns |
|---|---|---|
| Coordinator | Clarify the task, inspect the repository and decide what to delegate. | A plan, acceptance criteria and a final summary. |
| Implementer | Make the change and run the relevant tests. | A patch, test results and any unresolved issues. |
| Reviewer | Read the diff against the requirements and look for regressions. | Findings with file references and suggested checks. |
| Visual reviewer | Compare screenshots with the expected UI at relevant screen sizes. | Specific layout or rendering problems. |

For example, **NemoChonk Nano** can plan a change, **Qwen4** can implement it and run the tests, and **Nano** can then review the diff and test results. The reviewer can use a fresh conversation while the coordinator keeps the original plan.

### Performance targets

For interactive coding, I consider **around 20 tokens per second** the lower end of acceptable performance. At **30–50 tokens/s**, frequent exchanges with the assistant feel more comfortable. I can tolerate a slower model for a thorough code review that runs while I work on something else.

| Generation speed | Time to generate 600 tokens |
|---|---:|
| 10 tokens/s | 60 seconds |
| 20 tokens/s | 30 seconds |
| 30 tokens/s | 20 seconds |
| 50 tokens/s | 12 seconds |

These estimates cover generation alone. Count tokens spent on reasoning and tool calls as well as the visible answer. An agent may make several requests before it produces a patch, so the waiting time adds up.

For a short follow-up with the model already loaded and the previous context available, I aim for **under five seconds to the first token**. Measure that delay separately from generation speed. Repeat the test with a long conversation to see whether the model still meets both targets.

Measure a model switch separately. Time the entire Nano → Qwen4 → Nano task, including loading weights, restoring or processing the conversation and running tests. A faster coding model may save less time on a small edit than it costs to switch twice. Compare both approaches on the same task and check that the resulting patches pass the same tests.

## Hardware used for this guide

I built Strata on this desktop. The configuration illustrates how GPU memory and data transfer speeds affect model placement. Your machine can differ.

| Component | Configuration |
|---|---|
| CPU | Intel Core i5-12500, 6 cores and 12 threads |
| Motherboard | Gigabyte B660M GAMING X AX DDR4 |
| System memory | 64 GB (4 × 16 GB), XMP enabled at 3200 MT/s |
| Display | Intel UHD Graphics 770, motherboard HDMI output |
| Primary GPU | NVIDIA GeForce RTX 4070 Ti SUPER, 16 GB VRAM, PCIe 4.0 ×16 (`PCIEX16`) |
| Secondary GPU | NVIDIA GeForce RTX 4060, 8 GB VRAM, PCIe 3.0 ×4 (`PCIEX4`) |
| Storage | 1 TB NVMe SSD |
| Build environment | Ubuntu 26.04.1 LTS (x86-64), GCC 13, CUDA Toolkit 13.3 |

### Display, memory and PCIe slots

The monitor connects to the integrated Intel GPU. Neither NVIDIA card drives a display, leaving more VRAM available for inference. Both cards have CUDA compute capability **8.9**, so a single [CUDA build target](/localllm/setup/strata/#choose-the-gpu-architecture) (`89`) covers both. Their memory remains separate. Each card needs room for its share of the weights, conversation cache and working buffers.

The [motherboard specifications](https://www.gigabyte.com/Motherboard/B660M-GAMING-X-AX-DDR4-rev-1x/sp) explain why two full-length PCIe slots can behave differently. The CPU supplies 16 lanes to the upper slot, which holds the RTX 4070 Ti SUPER. The RTX 4060 uses the lower slot, wired for four lanes through the chipset. When an engine transfers weights from system RAM during inference, the choice of slot can affect how long the GPU waits for data.

System memory bandwidth matters for the same reason. Enabling the memory kit’s XMP profile in the firmware raised the transfer rate on this machine from 2400 to 3200 MT/s. That figure is the data rate of the memory, measured in millions of transfers per second.

### Linux DMA configuration

When a GPU transfers data directly to or from system memory, it uses direct memory access (DMA). An input–output memory management unit (IOMMU) can translate device addresses and limit which memory the GPU can access.

This machine boots with `iommu=pt`. The [Linux passthrough setting](https://docs.kernel.org/admin-guide/kernel-parameters.html) requests that devices bypass this translation by default. Both NVIDIA cards here report an [`identity` domain](https://github.com/torvalds/linux/blob/master/Documentation/ABI/testing/sysfs-kernel-iommu_groups).

In a separate transfer test, copying data from pinned system memory to the RTX 4070 Ti SUPER went from about 13.8 to 24.6 GB/s after this change. The RTX 4060 stayed near 3.3 GB/s. These figures measure host-to-GPU copies. Model generation speed depends on how much data the engine actually transfers.

Passthrough reduces DMA isolation for affected devices. I include this setting to explain the measurements. **Leave your system defaults in place to follow the guide.**

## Architecture of the local setup

I chose [this Strata fork](https://github.com/dlaszlo/strata) for its model-specific engines and control over weight placement. The assistant, the model router and the inference engine each have a separate job. You can test each one independently.

```text
Pi · conversation, project access and tool permissions
  ↓  messages, tool definitions and optional images
llama-swap · optional model routing
  ↓  request to the selected local server
Strata server · chat template, tokenizer and image reader
  ↓  token IDs and optional image embeddings
Inference engine · model weights and conversation cache
  ↑  generated tokens returned to the server
```

1. **The coding assistant** manages the conversation. A client such as [Pi](https://pi.dev/) describes tools the model can request, such as reading a file or running a command. An agent harness is the software that manages this loop.
2. **The optional router** selects a backend by model name. [llama-swap](https://github.com/mostlygeek/llama-swap) can start the requested server and unload another one to free memory. For one model, a client can connect directly to its server.
3. **The server** formats the messages according to the model's chat template. Its tokenizer turns that text into token IDs. When you attach a screenshot, a compatible image reader also supplies numerical representations of the image.
4. **The engine** runs the model on the available hardware. The server decodes the resulting tokens and returns text or a structured request to use a tool.
5. **The client** decides whether the requested action is allowed. For example, it can run a test and send the output back to the model for the next turn.

In the Nano → Qwen4 → Nano example, keeping Nano’s conversation and saving its computed state solve different problems. The client can resend the history after Nano reloads. If the engine also saved a compatible checkpoint, it can skip processing the matching part of that history again. This can save time on long conversations even though the model weights still have to load.

This separation helps with debugging. If a standalone engine can generate text but the assistant cannot open a test file, check the client's working directory and tool permissions first. If a model loads as text only, check the image reader and the server's model configuration before rebuilding the engine.

## Model selection

The models illustrate different installation paths. Choose just one to start.

| Model | Why start here? | What you will check |
|---|---|---|
| [Ornith 1.5 35B A3B](/localllm/setup/ornith/) | Both the language and image weights are ready to use. It is the shorter route. | File checksums, tokenizer export and an image encoded on the CPU. |
| [Qwen4 35B A3B](/localllm/setup/qwen4/) | The published weights need rearranging for Strata. This is the more useful route for understanding conversion. | Which original files remain necessary, how to prepare a prediction layer and what a screenshot looks like to the model. |
| [Mistral 5 Nano](/localllm/setup/nano/) | Start with the original NemoChonk weights. | Locate language and image tensors in the source checkpoint. |

Other candidates for the same setup include **Tess 4.5**, **Inkling 2 Mini**, **Hy4 Flash**, **Comet 60B** and **Muse Glimmer 1.5**.

## Check the budget before downloading

The build chapter uses Ubuntu 26.04 on x86-64, a working NVIDIA driver and CUDA. The commands in that chapter show how to identify your own GPU. These are the disk estimates for the releases used here.

- **Ornith** needs about 22 GiB of free space for the two downloads and the small tokenizer export.
- **Qwen4** needs about 70 GiB for the downloads and conversion outputs together. The build directory and optional experiments need additional room.
- **Nano** needs about 59 GiB for the source checkpoint alone. Allow roughly 130 GiB if you also convert it on the same drive.

Disk space, system RAM and GPU memory are separate budgets. At run time, the engine needs space for weights, temporary calculations and the state of the conversation. A longer context can consume more memory even when the weight files stay the same size.

## Where to go next

[Build Strata](/localllm/setup/strata/) to get the executables. Then [learn to read a model release](/localllm/setup/model-files/) before picking files. If you have already built the engine, you can start with the file guide.
