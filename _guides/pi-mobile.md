---
title: "Using Pi from a phone"
short: Mobile access
description: "Reconnect to a running Pi terminal over SSH with Herdr, or start a conversation in the Paseo mobile app."
date: 2026-12-25 14:26:00 +0100
step: 34
stage: pi
permalink: /localllm/setup/pi-mobile/
---

{% include chapter.html %}

The choice depends on what you want to resume. **Herdr over SSH** gives you the terminal you left running on the PC. **Paseo** gives you a mobile interface for managing projects and chatting with Pi. Both keep inference on the PC. The phone needs no direct access to Strata or llama-swap.

## Herdr over SSH

I tested this with [Herdr](https://herdr.dev/tui/docs/install/) on Ubuntu and an SSH client on my phone. It keeps Pi’s terminal interface, including the [status display](/localllm/setup/pi-status/) and live subagent output.

Start a named session on the PC.

```bash
herdr --session coding
```

In a Herdr pane, change to your project directory and run `pi`. To detach, press **Ctrl+B**, release both keys, then press **Q**. Leave Pi running.

From the phone, connect to the PC over [SSH](https://ubuntu.com/server/docs/how-to/security/openssh-server/) as the same Linux user. I use a VPN when away from home. Run the following command in the remote shell.

```bash
herdr session attach coding
```

The [same pane](https://herdr.dev/tui/docs/persistence-remote/) reappears, even if a command is still running. If you already use Herdr, `herdr session list` shows the names you can reattach to.

## Paseo

I also tried the [Paseo mobile app](https://github.com/getpaseo/paseo) with Pi in a separate test project. The phone connected over the VPN, and the daemon detected all eight local models. [Paseo can import a saved Pi conversation](https://paseo.sh/docs/providers/pi) if it can read the session files. Importing history starts a separate interaction. To control a live terminal from both devices, use the Herdr approach above.

This example assumes you have installed the [Paseo CLI](https://github.com/getpaseo/paseo) on the PC. Set your own password before allowing remote access.

```bash
paseo daemon set-password
```

Enter it twice at the prompt. Paseo stores a hash. This command also changes an existing password unless the daemon uses [`PASEO_PASSWORD`](https://paseo.sh/docs/server/access-and-permissions).

Setting a password alone does not start the server. With the daemon running and reachable over your VPN, choose **Direct connection** in the app and enter the daemon’s host address and port. Select **Add project**, choose the actual project directory on the PC, then select **Project directory** and **Pi**. I left the relay disabled.

**Access matters.** [Direct connections](https://paseo.sh/docs/security) need a trusted, encrypted route. Keep the daemon off the public internet. Paseo can open terminals with the daemon user’s permissions. The [Bash sandbox function](/localllm/setup/pi-sandbox/) does not apply when Paseo launches the Pi executable directly. For the trial, I ran the daemon itself inside Bubblewrap with one project mounted.

To sandbox just the Pi process, [Paseo supports a command override](https://paseo.sh/docs/providers/custom). Set the Pi provider’s command to the executable from [chapter 33](/localllm/setup/pi-sandbox/#install-the-launcher), using its full path on the daemon host. The daemon needs the nvm tools on its PATH and must launch from the project directory. Verify that a Pi shell command prints `1` for `printenv PI_SANDBOX` and cannot see the host’s `~/.bashrc`. This check covers the Pi process only. Other Paseo terminals retain the daemon’s permissions.

## Other options

- [tmux](https://github.com/tmux/tmux/wiki/Getting-Started) also keeps a terminal alive. Use `tmux new -s coding` on the PC, start Pi inside it and reconnect over SSH with `tmux attach -t coding`.
- [cmux](https://cmux.com/docs/getting-started) is a macOS terminal for managing several coding agents in tabs and panes.
- [Orca](https://orca.dev/docs/mobile) offers a mobile companion for monitoring agents, sending messages and reviewing diffs.
