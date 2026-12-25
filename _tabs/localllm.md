---
icon: fas fa-microchip
order: 0
permalink: /localllm/
description: "A local AI development environment on Ubuntu with Strata, llama-swap and Pi. Installation, model preparation and configuration."
---

The goal is to build a software development environment that uses local language models instead of large cloud-hosted models. The coding agents and the models they use should run on a single desktop PC built from affordable, readily available components.

I update the guide as I test new models, inference engines and development tools.

## Scope and current status

The guide covers the CUDA build on Ubuntu 26.04, model preparation, image encoder checks where supported and local server profiles for all eight models. The llama-swap chapters cover model switching, optional LAN access and a [test of checkpoint restoration](/localllm/setup/switch-test/). The Pi chapters cover model selection, web search, automatic checkpoints, live engine metrics and a [local coding team](/localllm/setup/pi-team/). See the [installation order](/localllm/architecture/#installation-order) for the full sequence.

{% assign chapters = site.guides | sort: 'step' %}
{% assign foundations = chapters | where_exp: 'item', "item.model != true and item.stage != 'serving' and item.stage != 'routing' and item.stage != 'pi'" %}
{% assign models = chapters | where: 'model', true %}
{% assign serving = chapters | where: 'stage', 'serving' %}
{% assign routing = chapters | where: 'stage', 'routing' %}
{% assign pi = chapters | where: 'stage', 'pi' %}

## Getting started

Read the first four chapters in order. Then prepare the models you want to run and follow their matching server chapters.

{% include chapter-list.html chapters=foundations %}

## Model preparation

[Compare the models](/localllm/setup/model-files/#choose-a-download-list) by disk space, conversion steps and image test. For a quick image test with ready-made files, start with Ornith. To follow the switching example unchanged, prepare [Nano](/localllm/setup/nano/) and [Qwen4](/localllm/setup/qwen4/).

{% include chapter-list.html chapters=models %}

## Strata server configuration

Read the common settings, then choose the profile for your model. Test Strata directly before adding llama-swap or Pi. Each model page includes optional tuning steps and measurements after the server checks.

{% include chapter-list.html chapters=serving %}

## Model switching with llama-swap

{% include chapter-list.html chapters=routing %}

## Setting up Pi for local development

Start with one model. For delegation, [install the extension](/localllm/setup/pi-subagents/), [configure the roles and their prompts](/localllm/setup/pi-team/) and [test the team](/localllm/setup/pi-team-test/) in a small Python project. The [Bubblewrap sandbox](/localllm/setup/pi-sandbox/) limits the whole team to one project while keeping network access. The final chapter covers [access from a phone](/localllm/setup/pi-mobile/) over SSH or with Paseo.

{% include chapter-list.html chapters=pi %}
