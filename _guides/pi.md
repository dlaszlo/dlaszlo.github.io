---
title: "Installing Pi on Ubuntu"
short: Installing Pi
description: "Check the Node.js version, install the Pi coding agent with npm and verify which executable your shell runs."
date: 2026-12-24 10:00:00 +0100
step: 25
stage: pi
permalink: /localllm/setup/pi/
---

{% include chapter.html %}

[Pi](https://pi.dev/) is the coding agent that runs in your project directory. It reads files, edits code and runs commands. In this setup, Pi sends model requests to llama-swap. Strata runs the selected model.

Install Pi once for your user account. You can run the commands below from any directory. The router and the models can stay stopped.

## Check Node.js and npm

Node.js runs the Pi command-line application. npm installs it. [Pi requires Node.js 22.19.0 or later](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/README.md).

```bash
node --version
npm --version
command -v node
command -v npm
```

The first two lines print the versions. The last two show which executables the shell found. This guide uses Node.js 26.15.1 and npm 11.21.3.

If you need Node.js, follow the [nvm installation instructions](https://github.com/nvm-sh/nvm#installing-and-updating), open a new terminal and run `nvm install 26.15.1`. With nvm, both paths should end in the same version’s `bin` directory.

## Install the Pi CLI

```bash
npm install -g @earendil-works/pi-coding-agent@1.11.0
```

The `-g` option makes the `pi` command available across projects. With nvm, global packages belong to the active Node.js version. Switching Node.js versions can therefore change which Pi installation your shell finds. You can run this command without `sudo` under nvm.

npm may flag `node-domexception` as deprecated and ask about the `protobufjs` postinstall script. Both warnings concern dependencies. [Pi’s installation instructions](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/README.md) confirm that Pi works without dependency install scripts. Leave the npm permissions unchanged and verify the CLI below.

## Verify the installation

```bash
command -v pi
pi --version
```

With nvm, expect `pi` beside `node` and `npm`, and the version number `1.11.0`. These checks do not start a conversation or load a model.

## Locate the user configuration

Pi reads [user settings](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/configuration.md) from `~/.pi/agent` by default. Keep the model definitions here so they are available in every project.

```bash
mkdir -p ~/.pi/agent
cd ~/.pi/agent
ls -la
```

A fresh installation can have an empty directory. Two files control how Pi connects to the local models.

- `models.json` defines the provider, its API address and the models Pi can request.
- `settings.json` selects the default provider, model and reasoning level.

Pi manages the dynamic model catalog in `models-store.json`. If you followed the [LAN setup](/localllm/setup/llama-swap/#generate-a-key-for-pi), `auth.json` already contains the credential for the `strata` provider.

Next, [configure Pi for the local models](/localllm/setup/pi-models/).
