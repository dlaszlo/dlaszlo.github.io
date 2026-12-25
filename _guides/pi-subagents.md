---
title: "Installing and using subagents in Pi"
short: Subagents in Pi
description: "Install pi-subagents, restrict model selection to Strata and follow a child session from the terminal."
date: 2026-12-24 23:40:00 +0100
step: 30
stage: pi
permalink: /localllm/setup/pi-subagents/
---

{% include chapter.html %}

A subagent is a separate Pi session with a task, a model and a set of tools. For example, a scout can read several source files and return a list of relevant functions. The parent conversation receives the result without having to include every file the scout read.

There are two ways to start one. In an ordinary message, ask the coordinator to delegate. For direct control, type `/run` followed by the role and its task. Both use the same agent files.

One model can serve both sessions. If the child requests a different model, llama-swap loads it on demand. On the reference desktop both GPUs can be busy serving one model, so the examples run one child at a time. When the parent next needs its own model, the router switches back. [Checkpoint reuse](/localllm/setup/pi-checkpoints/) can reduce the time required to process the parent’s history again.

## Install the extension

Start with [Pi 1.11.0 and the Strata provider](/localllm/setup/pi-models/). The full team uses Nano, Qwen4, Muse and Tess. You can start with Nano alone by using its model ID in every role.

Run these commands in a shell, outside Pi. Installing at user level makes the extension available in existing repositories. No project template or launcher is required.

```bash
cd ~/.pi/agent
pi install npm:pi-subagents@0.90.0
pi list
```

Look for `npm:pi-subagents@0.90.0` under **User packages**. This pins the [extension](https://github.com/nicobailon/pi-subagents) version used here. Pi adds it to `settings.json` and installs its dependencies under `npm/`. Finish the configuration before opening a new Pi session.

## Select local models

```bash
vi ~/.pi/agent/settings.json
```

Keep the existing settings and other packages. In `packages`, replace just the string `"npm:pi-subagents@0.90.0"` with the object shown below. Add `subagents` at the top level, alongside `packages`. This is a complete example for an installation with no other extensions managed by the package installer.

```json
{
  "defaultProvider": "strata",
  "defaultModel": "mistral-5-nano",
  "defaultThinkingLevel": "high",
  "packages": [
    {
      "source": "npm:pi-subagents@0.90.0",
      "prompts": [],
      "skills": []
    }
  ],
  "subagents": {
    "disableBuiltins": true,
    "modelScope": {
      "enforce": true,
      "strict": true,
      "allow": ["strata/*"]
    }
  }
}
```

- `prompts` and `skills` omit the package’s optional shortcuts and workflow instructions. The extension and its commands remain available.
- `disableBuiltins` removes the bundled roles, including the adapters for external coding assistants. The next chapter supplies six local roles.
- `modelScope` checks the resolved provider and model ID. With both flags enabled, the restriction also applies to models inherited from the parent or specified in an agent file.

After saving, `pi list` shows `(filtered)` next to the package because its prompts and skills are excluded.

**Use trusted repositories.** A project can supply its own settings and agents. The model restriction controls the provider used for delegation. It does not sandbox commands or block network access. The parent, the developer and the extension itself can execute commands with your account’s permissions. Web search can send queries outside the machine.

## Run one child at a time

```bash
mkdir -p ~/.pi/agent/extensions/subagent
vi ~/.pi/agent/extensions/subagent/config.json
```

This file contains the extension’s own settings. Use the following object directly, without a `subagents` wrapper.

```json
{
  "toolActivation": "eager",
  "asyncByDefault": false,
  "globalConcurrencyLimit": 1,
  "parallel": { "concurrency": 1 },
  "autoResume": false,
  "scheduledRuns": { "enabled": false },
  "missions": { "enabled": false },
  "disabledFeatures": [
    "workflow-scripts", "missions", "agent-management",
    "external-machines", "session-sharing", "gates"
  ]
}
```

`eager` exposes the `subagent` tool from the start. Foreground execution lets the parent wait for the result. The concurrency settings limit children within a run and set the default for parallel tasks. They cannot serialize independent Pi sessions or prevent an explicit background launch.

Automatic resumption, scheduled runs and automatic mission records are off. The remaining switches remove scripted workflows, mission commands, agent editing through the tool, remote machines, session uploads and shell gates. The direct `/run` command still works.

## Follow a run

[Create the agent files](/localllm/setup/pi-team/) before trying the commands below. Start a new `pi` session in a trusted project. Use `/run` when you want to select a role directly.

```text
/run scout Find the test command in this project. Cite the file that defines it. Do not run it.
```

The task after the agent name is the child’s brief. Include the relevant paths and the question. A fresh child has no earlier conversation to resolve phrases such as “the file we just discussed”.

With the [Strata display extension](/localllm/setup/pi-status/), the child’s work appears in the main chat. Each line starts with its role, including lines that wrap. Thinking appears in muted italics when the local model streams it. Replies and tool activity use separate colors. A developer running tests might produce the following lines.

```text
[developer] I’ll run the parser tests first.
[developer] pytest · 12s
[developer] tests/test_parser.py .....
```

The footer shows the active role, model, effort and current operation. If the shell redirects output to a file, the timer can advance without any new lines appearing. The chat previews the last two lines of shell output. Expand it to see up to the last 2,000 characters per command.

| Control | What it shows or does |
|---|---|
| `/subagents` | Inspect the available roles, models and prompts. |
| `Ctrl+T` | Show or hide thinking in the parent and child displays. |
| `Ctrl+O` | Expand tool output and reopen recent child activity after a run. Press again to collapse. |
| `/subagents-fleet` | Open the inspector for this session’s children. |
| `↑` or `↓` in the inspector | Select a child and check its model, state and recorded results. |
| `PgUp` or `PgDn` | Scroll through the selected child’s output. |
| `x` | Toggle tool details in the inspector. |
| `q` | Close the inspector without interrupting the child. |
| `Esc` in the main conversation | Interrupt the parent and its foreground child. |
| `/subagents-doctor` | Show diagnostics for the extension. |

Child sessions can persist on disk even when the parent runs with `--no-session`. Treat the transcripts as project data.

## Send a message during a run

When the coordinator calls a foreground child, type a correction in the main editor and press **Enter**. Pi shows **Steering** while the message is queued. The coordinator receives it after the subagent tool returns. **Alt+Up** brings queued messages back into the editor for changes.

A direct `/run` leaves the coordinator available. In that case, pressing **Enter** can start a separate coordinator request immediately. If the models differ, this can trigger a model swap.

In both cases the main editor addresses the coordinator. With the single foreground setup here, `pi-subagents@0.90.0` rejects direct `/subagents-steer` messages to that child. A queued correction cannot stop a command already in progress.

## Alternative for direct messaging

If you often need to redirect a running child, [@tintinweb/pi-subagents](https://github.com/tintinweb/pi-subagents#agent-mentions) supports direct messages. I tested version 0.27.0 in a separate Pi 1.11.0 profile with `agentMentions` set to `direct`. Nano delegated a task to Qwen4. While the developer was running a shell command, I asked it to include a unique marker so I could verify delivery.

```text
@developer Also include SECOND_991 in your reply.
```

The command finished normally. Qwen4 included the marker in its reply, and Nano received it in the result. Check the agent’s status before sending. The same syntax can resume a finished agent or start a new one for an available role.

You can also select a running agent in FleetView and press **Enter** to open its conversation. Press **Enter** again to compose a message.

The viewer showed tool calls and replies, but only a `thinking…` indicator during reasoning. This guide uses [pi-subagents by nicobailon](https://github.com/nicobailon/pi-subagents) with the [inline display](/localllm/setup/pi-status/#how-the-child-display-works) and strict model selection. Continue with the [agent definitions](/localllm/setup/pi-team/) using the package installed above.
