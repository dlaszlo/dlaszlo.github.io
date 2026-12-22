---
title: "Introduction"
short: Introduction
description: "What happens when you ask a local coding assistant to fix a test? Follow the request and choose a runtime."
date: 2026-12-23 00:25:00 +0100
step: 1
permalink: /localllm/introduction/
---

{% include chapter.html %}

Imagine opening a terminal in an existing project and giving your coding assistant this task.

> Find out why the parser test fails on an empty string. Show me the smallest fix, run the test again and explain what changed.

A language model can suggest a fix. To investigate *your* failure, something also has to find the test, read the code, run the test command and return the result to the model. You can run all those pieces on your own computer.

The goal of this guide is to understand that setup well enough to build it again from a clean Ubuntu installation. You should be able to change the model without changing how you work in the repository, and to tell which part failed when a request goes wrong.

## What does local mean?

A **large language model** (LLM) takes a sequence of tokens and predicts what can come next. Tokens can be words, pieces of words, punctuation or whitespace. The model's learned numbers are called **weights**. The calculation that uses them to produce a response is **inference**.

Local inference means the machine running those calculations is under your control. You can choose which model reads your code, decide how much memory it can use and run without sending each prompt to a hosted model. You also take responsibility for downloads, updates, memory limits and the commands the assistant can run.

Local inference alone says little about network access. A tool can still fetch a URL, a package manager can contact a registry and a client can be configured to use a remote endpoint. Check those settings separately before working with private code.

## Follow one request

The simplest useful test needs just one model. Here is how the pieces fit together in the larger setup.

```text
You, in a project directory
  ↓  “Why does this test fail?”
Pi, the coding assistant
  ↓  conversation and available tools
llama-swap, when switching models
  ↓  request for a particular model
Strata server
  ↓  token IDs and optional image embeddings
Inference engine + model weights
  ↑  generated tokens
```

1. **The coding assistant** manages the conversation. A client such as [Pi](https://pi.dev/) describes tools the model can request, such as reading a file or running a command. An agent harness is the software that manages this loop.
2. **The optional router** selects a backend by model name. [llama-swap](https://github.com/mostlygeek/llama-swap) can start the requested server and unload another one to free memory. For one model, a client can connect directly to its server.
3. **The server** formats the messages according to the model's chat template. Its tokenizer turns that text into token IDs. When you attach a screenshot, a compatible image reader also supplies numerical representations of the image.
4. **The engine** runs the model on the available hardware. The server decodes the resulting tokens and returns text or a structured request to use a tool.
5. **The client** decides whether the requested action is allowed. If the test runs, the client can send the failure message back to the model. The next answer can then refer to actual output.

This separation helps with debugging. If a standalone engine can generate text but the assistant cannot open a test file, check the client's working directory and tool permissions first. If a model loads as text only, check the image reader and the server's model configuration before rebuilding the engine.

## Which software can run a model?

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

## Which models are in the guide?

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
