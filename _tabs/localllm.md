---
icon: fas fa-microchip
order: 0
permalink: /localllm/
description: "Build a local coding assistant on Ubuntu. Choose a runtime, compile Strata and prepare a model with vision."
---

Run a coding assistant on your own hardware and control which models and tools can access your projects. Start with privacy, model capabilities and memory requirements. Then build Strata on Ubuntu 26.04 and learn how to choose the right files for each engine.

{% assign chapters = site.guides | sort: 'step' %}
{% assign foundations = chapters | where_exp: 'item', "item.model != true" %}
{% assign models = chapters | where: 'model', true %}

## Getting started

{% include chapter-list.html chapters=foundations %}

## Model guides

Ornith has the fewest preparation steps. Qwen4 shows how to split and repack weights. The Nano chapter starts with the original Safetensors files and their index.

{% include chapter-list.html chapters=models %}
