---
icon: fas fa-microchip
order: 0
permalink: /localllm/
description: "Build a local coding assistant on Ubuntu. Choose a runtime, compile Strata and prepare a model with vision."
---

This guide follows a coding request from a terminal to a model running on your own hardware. Start with the introduction, build Strata on Ubuntu 26.04, then learn to read a model release before downloading it.

{% assign chapters = site.guides | sort: 'step' %}
{% assign foundations = chapters | where_exp: 'item', "item.model != true" %}
{% assign models = chapters | where: 'model', true %}

## Getting started

{% include chapter-list.html chapters=foundations %}

## Model guides

Choose either model. Ornith has fewer preparation steps. Qwen4 shows how to split and repack weights. Both guides include a test you can run before starting the language model.

{% include chapter-list.html chapters=models %}
