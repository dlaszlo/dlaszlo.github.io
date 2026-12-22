---
title: "Introduction"
short: Introduction
description: "Privacy, control over model updates and the hardware cost of running a coding assistant locally."
date: 2026-12-23 00:25:00 +0100
step: 1
permalink: /localllm/introduction/
---

{% include chapter.html %}

A coding assistant may include source files, stack traces, terminal output and screenshots in a single request. Running the model locally lets you keep those inputs on your own hardware, choose when to upgrade and test a new release against the same codebase before you switch.

This guide starts with a clean Ubuntu installation. It separates the coding assistant from the software that runs the model, so you can change models without changing your editor or adding configuration files to every repository.

## Where the data goes

A **large language model** (LLM) processes a sequence of **tokens**, which can represent words, parts of words, punctuation or whitespace. Its **weights** are the numbers it learned during training. Using those weights to predict new tokens is called **inference**.

Local inference keeps the model computation on your machine. Check the rest of the system separately. A web search tool sends queries to a third party, an extension may log prompts and a client with a cloud fallback may forward a conversation if the local server fails. For private work, verify which endpoints the client uses, where it stores history and which tools have network access.

## Keeping quality predictable over time

A hosted coding assistant can behave differently even when your code and client configuration stay the same. Depending on the service, the provider can change the model, inference settings, runtime environment or usage restrictions without asking you to approve each change. For example, [Anthropic’s December 2026 announcement](https://www.anthropic.com/news/expanding-safeguards-ai-research) describes how some requests involving language model pretraining can fall back to an earlier model.

With an **open-weight model**, you can download the weights and keep a specific release under its license. Once you have a setup that works well, keep the exact model files, pin the engine and library versions, and save the prompt template and generation settings. You decide when to change any of them.

For example, keep a small set of code reviews with known defects. Before upgrading the engine, run both versions on the same inputs and compare how often each finds the defects and how many false alarms it raises. Individual answers can vary even with the same settings. Keeping the working setup gives you a baseline for measuring quality over time and a version to roll back to if quality drops.

Tool permissions remain a separate safety control. A review assistant can have read-only access to the repository regardless of which model you use.

## How close are local models to the frontier?

One way to measure the gap is to ask when a proprietary model first reached the score of a model whose weights you can download today. [Sebastian Raschka’s December 2026 comparison](https://sebastianraschka.com/llm-architecture-gallery/open-weight-gap/) uses the Artificial Analysis Progress Index v1. Three releases illustrate the range.

| Open weights released | Score | First proprietary model to reach that score or higher | Gap at release |
|---|---:|---|---:|
| Qwen4 35B A3B, Dec 3 | 305.0 | GPT-5.4, Mar 5 | 273 days |
| Mistral 5 Nano, Dec 17 | 323.8 | Claude Fable 5, Jun 9 | 191 days |
| Muse Glimmer 1.5, Dec 18 | 323.6 | Claude Fable 5, Jun 9 | 192 days |

For these three releases, the gap was roughly **six to nine months** on this index. The scores describe the evaluated models. They do not predict how a particular quantized copy will handle a large repository, choose tools or interpret a screenshot. For a coding assistant, I would also compare how often it produces a patch that passes the project's tests, how much intervention it needs and how long the whole task takes.

## What fits on consumer hardware?

The size of the weights explains why this has become practical on a desktop. Storing 35 billion parameters at 16 bits apiece takes about 70 GB. At four bits apiece the raw calculation drops to 17.5 GB. **Quantization** reduces the number of bits used to store weights. Real files also contain scaling factors, metadata and some tensors stored at higher precision.

For example, the [Ornith language model in this guide](/localllm/setup/ornith/) occupies about 20.2 GiB. Even the weights alone exceed the memory of a 16 GiB graphics card. The engine also needs working memory and a cache for the conversation. Depending on the engine, you can choose a smaller model, split the work across GPUs or keep some weights in system RAM at a cost in speed.

[Meta describes Muse Glimmer 1.5](https://research.meta.ai/blog/muse-glimmer-1-5) as a 30B model that can run on a single consumer GPU. Whether local inference saves you money depends on the hardware you already own, electricity costs and how often you use it. Measure the time to complete a typical task before buying more memory or a faster card.

## Hardware used for this guide

I built Strata on the following desktop. Use these specifications as a reference when estimating memory requirements and choosing a CUDA build target. You can follow the guide with different hardware.

| Component | Configuration |
|---|---|
| CPU | Intel Core i5-12500, 6 cores and 12 threads |
| System memory | 64 GB DDR4-3200 |
| Primary GPU | NVIDIA GeForce RTX 4070 Ti SUPER, 16 GB VRAM |
| Secondary GPU | NVIDIA GeForce RTX 4060, 8 GB VRAM |
| Storage | 1 TB NVMe SSD |
| Build environment | Ubuntu 26.04.1 LTS (x86-64), GCC 13, CUDA Toolkit 13.3 |

Both GPUs have CUDA compute capability **8.9**, so one [CUDA build target](/localllm/setup/strata/#choose-the-gpu-architecture) (`89`) covers both cards. Their memory stays separate. To use both cards for a model like Ornith, the engine must support splitting the workload, and each card must have room for its share of the weights, cache and working buffers.

## Architecture of the local setup

Start with one model and a direct connection to its server. The optional router becomes useful when several models share the same hardware.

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

This separation helps with debugging. If a standalone engine can generate text but the assistant cannot open a test file, check the client's working directory and tool permissions first. If a model loads as text only, check the image reader and the server's model configuration before rebuilding the engine.

## Choosing an inference runtime

You only need one inference route to get started. Some tools offer a complete application, while others let you control the engine directly.

| Starting point | When it makes sense |
|---|---|
| [LM Studio](https://lmstudio.ai/docs/app) | You want to browse models, try a chat in a desktop app and inspect settings visually. |
| [Ollama](https://docs.ollama.com/quickstart) | You want a short command-line path to running a supported model and using a local API. |
| [llama.cpp](https://github.com/ggml-org/llama.cpp) | You have a compatible GGUF file and want direct control over CPU and GPU placement, context and the server. |
| [vLLM](https://docs.vllm.ai/en/latest/getting_started/quickstart/) | You are evaluating a server for multiple concurrent requests on supported hardware. |
| [Strata](https://github.com/dlaszlo/strata) | You want to build model-specific engines, inspect how weights are prepared and choose how to distribute inference work. |

Check support for the exact architecture, weight format, vision components and hardware before choosing a runtime. A model that works in one engine may need different files in another.

This series uses the linked Strata fork. It makes several useful distinctions visible. You can build two executables with the same name but different dimensions, inspect a model before allocating GPU memory and test the vision encoder without starting the language model. The other tools in the table are alternatives. You can skip installing them.

## Model selection

The first two models illustrate different installation paths. Choose just one to start.

| Model | Why start here? | What you will check |
|---|---|---|
| [Ornith 1.5 35B A3B](/localllm/setup/ornith/) | Both the language and image weights are ready to use. It is the shorter route. | File checksums, tokenizer export and an image encoded on the CPU. |
| [Qwen4 35B A3B](/localllm/setup/qwen4/) | The published weights need rearranging for Strata. This is the more useful route for understanding conversion. | Which original files remain necessary, how to prepare a prediction layer and what a screenshot looks like to the model. |

For a larger coding workflow, consider **NemoChonk Nano** for planning and **Qwen4** for a coding task. A separate review could use the original model again. Other candidates include **Tess 4.5**, **Inkling 2 Mini**, **Hy4 Flash**, **Comet 60B** and **Muse Glimmer 1.5**. These are choices to evaluate on your own tasks. The two linked models are the ones with complete preparation chapters here.

Switching back to the planner raises two separate questions. Does the client still have the conversation? Can the engine reuse the computation for that conversation? The client can resend the history after a model switch. Without a compatible saved state, the engine must process it again. A model switch can therefore work correctly and still be slow.

## Check the budget before downloading

The build chapter uses Ubuntu 26.04 on x86-64, a working NVIDIA driver and CUDA. The commands in that chapter show how to identify your own GPU. These are the disk estimates for the releases used here.

- **Ornith** needs about 22 GiB of free space for the two downloads and the small tokenizer export.
- **Qwen4** needs about 70 GiB for the downloads and conversion outputs together. The build directory and optional experiments need additional room.

Disk space, system RAM and GPU memory are separate budgets. At run time, the engine needs space for weights, temporary calculations and the state of the conversation. A longer context can consume more memory even when the weight files stay the same size.

Time to the first token includes processing the prompt. Tokens per second during generation describe what happens afterwards. For a coding task, measure both. Reading a large repository excerpt can take longer than writing a short fix.

## Where to go next

[Build Strata](/localllm/setup/strata/) to get the executables. Then [learn to read a model release](/localllm/setup/model-files/) before picking files. If you have already built the engine, you can start with the file guide.

The current chapters take you through model preparation and a standalone image test. Connecting the server to a coding client and granting it access to a project are separate steps. You don't need to give any tool access to your code to follow these chapters.
