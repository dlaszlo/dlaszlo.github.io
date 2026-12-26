---
title: "Sandboxing Pi with Bubblewrap"
short: Pi sandbox
description: "Limit Pi and its subagents to one project, keep local models and web search available, and verify the boundary from the terminal."
date: 2026-12-25 11:30:00 +0100
step: 33
stage: pi
permalink: /localllm/setup/pi-sandbox/
---

{% include chapter.html %}

An agent with a shell can normally read your SSH keys, edit a neighbouring checkout or run a test that writes to your real home directory. A prompt gives the agent instructions. Linux can enforce which directories the process sees.

This chapter uses [Bubblewrap](https://github.com/containers/bubblewrap) to start the entire Pi session inside a private filesystem. The coordinator, foreground subagents, extensions, shell commands and test processes share the same boundary. A Bash function keeps the usual `pi` command. Nothing needs to be installed in each repository.

## What the sandbox allows

| Resource | Access from Pi |
|---|---|
| Directory where you start Pi | Read and write, including its subdirectories, Git metadata and any secrets stored there |
| Other checkouts and personal files | Hidden unless you start Pi in a parent directory that contains them |
| Agent definitions, extensions, npm packages and model catalog | Read-only |
| Session history, settings, trust decisions and MCP | Persistent, separate for each project directory |
| Git | Your configured author name and email, plus the repository’s own settings |
| `~/.agents/` | Read-only, including shared skills and their supporting files |
| Rest of the home directory | Hidden except for the path to the project and the files listed above |
| Temporary files and build caches | Private writable storage, discarded on exit |
| Network | Internet, LAN and local services, including llama-swap and SearXNG |

**Choose the directory carefully.** Start in the project root. Starting in a subdirectory hides its parent, which can hide the repository’s Git metadata. Starting above several projects exposes all of them. A linked Git worktree can depend on metadata outside its directory.

Use this configuration with trusted projects. A command can still delete project files, change Git hooks, read a project’s `.env` or send data over the network. The sandbox sets no CPU, memory or disk quota. Review changes before running project code outside it.

Keep sensitive credentials outside the checkout. For services that support it, an agent proxy can authenticate approved requests without giving the program the underlying key. A secret injected into the program’s environment is still readable by that program.

## Install the launcher

This example uses Bash on Ubuntu 26.04, [Pi installed under nvm](/localllm/setup/pi/), the [Strata provider](/localllm/setup/pi-models/) and llama-swap on the same machine. The optional extensions in the preceding chapters can stay installed. Keep credentials out of the files and directories shared with Pi, including extension settings and role definitions. The launcher was verified with Pi 1.11.0 and 1.12.0.

```bash
sudo apt install bubblewrap jq git
bwrap --version
vi ~/.pi/sandbox.bash
```

Save the entire script below. It works both as a Bash function and as an executable for other launchers. The closing `JS` must start in the first column. It ends the short Pi extension embedded in the Bash function.

```bash
#!/usr/bin/env bash
pi() (
  set -euo pipefail
  if [[ ${1-} == --no-sandbox ]]; then
    [[ ${BASH_SOURCE[0]} != "$0" ]] || { echo "Use an interactive shell for host access." >&2; exit 2; }
    shift
    command pi "$@"
    exit $?
  fi

  umask 077
  root=$(pwd -P) || exit 1
  case "$root" in
    "$HOME"|"$HOME"/.*|"$HOME"/dev|"$HOME"/projects|"$HOME"/src)
      echo "Choose a project directory." >&2; exit 2 ;;
    "$HOME"/*|/tmp/*|/mnt/*/*|/media/*/*|/work/*) ;;
    *) echo "Choose a project in an allowed location." >&2; exit 2 ;;
  esac

  profile=$HOME/.pi/agent
  agent=/run/pi/agent
  nodebin=$(dirname "$(type -P node)")
  [[ -x "$nodebin/pi" && "$nodebin" == "${NVM_DIR:-$HOME/.nvm}"/versions/node/*/bin ]] ||
    { echo "Install Pi in the active nvm version." >&2; exit 1; }

  id=$(printf %s "$root" | sha256sum) || exit 1
  id=${id%% *}
  state=$HOME/.pi/sandbox-profiles/$id
  sessions=$HOME/.pi/sandbox-sessions/$id

  models=$(jq -e '
    .providers.strata | select(.baseUrl | test("^http://(localhost|127[.]0[.]0[.]1)(:[0-9]+)?/"))
    | {api, baseUrl, compat, models: [.models[] | del(.headers,.apiKey)], apiKey:"offline",
       headers: ((.headers // {}) | with_entries(select(.key == "X-Strata-Checkpoints")))}
    | {providers:{strata:.}}
  ' "$profile/models.json") || { echo "Check the local Strata provider." >&2; exit 1; }

  mkdir -p -- "$sessions" "$state" || exit 1
  mounts=()
  for name in settings.json trust.json mcp.json mcp-auth.json; do
    if [[ ! -e "$state/$name" ]]; then
      if [[ $name == settings.json ]]; then
        seed=$(jq -e --arg hook "$agent/extensions/local-router.js" '
          .subagents.defaultSubagentOnlyExtensions += [$hook]
        ' "$profile/settings.json") || exit 1
      else
        seed='{}'
      fi
      (set -C; printf '%s\n' "$seed" > "$state/$name") || exit 1
    fi
    mounts+=(--bind "$state/$name" "$agent/$name")
  done

  for path in "$profile"/{AGENTS.override.md,AGENTS.md,AGENTS.MD,CLAUDE.md,CLAUDE.MD} \
      "$profile"/{SYSTEM.md,APPEND_SYSTEM.md,agents,skills,prompts,themes,keybindings.json} \
      "$profile"/{web-search.json,extensions/*,npm/node_modules,npm/package.json,npm/package-lock.json}; do
    if [[ -e "$path" ]]; then mounts+=(--ro-bind "$path" "$agent/${path#"$profile"/}"); fi
  done
  for path in /etc/{alternatives,ld.so.cache,hosts,nsswitch.conf,resolv.conf,passwd,group,localtime} \
      /etc/{ssl/certs,ssl/openssl.cnf,os-release,services,protocols,fonts} \
      /sys/devices/system/cpu/{possible,present,online,offline,cpu[0-9]*/topology}; do
    if [[ -e "$path" ]]; then mounts+=(--ro-bind "$path" "$path"); fi
  done

  identity='[user]'
  for name in name email; do
    if value=$(git config --global --get "user.$name"); then
      identity+=$'\n'"$name = $(jq -Rn --arg v "$value" '$v')"
    fi
  done
  bwrap --die-with-parent --new-session --unshare-all --unshare-user \
    --disable-userns --share-net --cap-drop ALL --clearenv \
    --setenv PI_SANDBOX 1 --setenv HOME "$HOME" --setenv USER "$USER" --setenv LANG C.UTF-8 \
    --setenv TERM "${TERM:-xterm-256color}" --setenv COLORTERM "${COLORTERM:-}" \
    --setenv PATH /opt/node/bin:/opt/tools:/usr/local/bin:/usr/bin:/bin \
    --setenv PI_CODING_AGENT_DIR "$agent" --setenv TMPDIR /run/pi/tmp \
    --setenv XDG_CACHE_HOME /run/pi/cache --setenv npm_config_cache /run/pi/cache/npm \
    --setenv GIT_CONFIG_GLOBAL /run/pi/gitconfig --setenv GOPATH /run/pi/cache/go \
    --setenv CARGO_HOME /run/pi/cache/cargo --setenv GRADLE_USER_HOME /run/pi/cache/gradle \
    --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/sbin /sbin \
    --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
    --proc /proc --dev /dev \
    --perms 1777 --tmpfs /tmp --perms 1777 --tmpfs /dev/shm \
    --tmpfs "$HOME/.m2" \
    --tmpfs "$agent" --tmpfs /run/pi/tmp --tmpfs /run/pi/cache \
    --ro-bind-try "$HOME/.agents" "$HOME/.agents" \
    --ro-bind-try "$HOME/.local/bin/uv" /opt/tools/uv \
    --ro-bind-try "$HOME/.local/bin/uvx" /opt/tools/uvx \
    --ro-bind "${nodebin%/bin}" /opt/node "${mounts[@]}" \
    --ro-bind-data 5 /run/pi/gitconfig \
    --ro-bind-data 3 "$agent/models.json" \
    --ro-bind-data 4 "$agent/extensions/local-router.js" \
    --bind "$sessions" "$agent/sessions" --bind "$root" "$root" \
    --remount-ro /proc --remount-ro /dev --remount-ro / \
    --chdir "$root" -- /opt/node/bin/pi "$@" 5<<<"$identity" 3<<<"$models" 4<<'JS'
export default function (pi) {
  pi.on("before_provider_headers", (event, ctx) => {
    if (ctx.model?.provider === "strata") event.headers.Authorization = null;
  });
}
JS
)

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  pi "$@"
fi
```

Check the syntax, then open your Bash startup file.

```bash
bash -n ~/.pi/sandbox.bash && chmod 700 ~/.pi/sandbox.bash
vi ~/.bashrc
```

If the syntax check reports an error, correct it first. Add this line once at the end of `~/.bashrc`.

```bash
source "$HOME/.pi/sandbox.bash"
```

Open a new Bash terminal or run that same line in the current terminal. Already running Pi sessions keep their original permissions. Verify the function is active before opening a project.

```bash
type -t pi
```

Expect `function`. A result of `file` means this shell would run the unwrapped executable. Other launchers can execute `~/.pi/sandbox.bash` directly from the project directory if the active nvm version is on their PATH. The executable rejects `--no-sandbox`.

## How it works

### Project and history

The parentheses give the function its own shell environment. `pwd -P` resolves the current directory to its physical path. The two branches of the directory check reject the home directory, hidden directories immediately below it and several common collections of projects, then accept the listed project locations. These are guardrails against opening too much by accident. Adjust the allowed locations for your own workspace.

The SHA-256 digest of the physical directory path selects two stores. Pi keeps conversation history under `~/.pi/sandbox-sessions` and profile data under `~/.pi/sandbox-profiles`. Launching Pi from the same directory reuses both. A different path gets a separate profile. Tools running in a project can read and modify that project’s sandbox history and profile.

The global history stays outside. Pi’s conversation files and [Strata’s model checkpoints](/localllm/setup/pi-checkpoints/) serve different purposes. Resuming a conversation restores its session ID. Whether Strata can reuse a saved prefix also depends on the model, the available slots and the prompt.

### Settings and trust

On the first launch in a directory, the script copies your Pi settings and adds the router extension for foreground subagents. Changes saved with `/settings` or `/trust` survive a restart in that directory. Later edits to the host’s `settings.json`, including new package declarations, only seed new profiles. To edit an existing sandbox profile, exit Pi and run these commands from the project root.

```bash
id=$(printf %s "$(pwd -P)" | sha256sum)
vi "$HOME/.pi/sandbox-profiles/${id%% *}/settings.json"
```

Pi reads your global keybindings, prompt templates, themes, skills and instruction files directly when present. The mounts are read-only. A trusted project can also supply its own [Pi configuration](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/configuration.md). Its `.pi/APPEND_SYSTEM.md` takes precedence over the shared one. Check it if the coordinator behaves differently in one repository.

### MCP servers

Each project starts with an empty sandbox MCP list. The launcher leaves the host’s global servers and OAuth credentials outside. To add a server, run its normal `pi mcp add` command **from the project root**. Use `pi mcp login` if required. The sandbox stores the registration in `mcp.json` and its own OAuth data in `mcp-auth.json`. Both files persist in the project’s private profile. Pi calls this scope “global” because it sees only that profile. A trusted project's own `.pi/mcp.json` can override entries with the same name.

Only register servers you trust. Sandbox processes can read tokens saved in that profile. A local stdio server needs its executable and dependencies inside the sandbox. With an HTTP server, the service itself determines what an authorized call can do. For an example, see [web search with a hosted provider](/localllm/setup/pi-web-search/#hosted-alternative-with-tavily).

```bash
pi mcp list
```

This connects to enabled servers. Check the server name and tools. Run the same command after reopening the project to verify persistence. The six [specialists](/localllm/setup/pi-team/) have explicit tool lists. To give one specialist a particular MCP tool, add `mcp:server/tool` to that role’s tools using the names reported by the server.

### Shared skills

Pi discovers skills under `~/.agents/skills/` when it starts. For example, a skill named `review` in `~/.agents/skills/review/SKILL.md` appears as `/skill:review`. In Pi, type `/skill:` to see the available commands.

`--ro-bind-try` makes the entire `~/.agents/` directory readable at the same path and skips it if it does not exist. Keep credentials out of this directory. A skill can read its helper scripts, but those scripts still need their dependencies inside the sandbox and a writable location for any output.

### Local models and the API key

The first `jq` command builds a temporary catalog from the local Strata provider. It keeps the model settings and the optional checkpoint header. The real `auth.json` stays outside. The launcher reads `baseUrl` from `~/.pi/agent/models.json` and accepts HTTP addresses on `127.0.0.1` or `localhost`. If the router port changes, update it only in `models.json`.

Pi needs a value for the API key to make the provider available. The placeholder `offline` would fail authentication on a router with LAN access enabled. The embedded extension uses Pi’s `before_provider_headers` event to remove the authorization header for Strata. The [router configuration in this guide](/localllm/setup/llama-swap/#optional-access-from-a-trusted-lan) accepts requests without a key from loopback. LAN clients still need their own key.

Foreground children in [pi-subagents](/localllm/setup/pi-subagents/) load a separate set of extensions. The initial settings include the same hook in the child defaults. An agent with its own `subagentOnlyExtensions` list must include the hook explicitly. The six example agents use the shared default.

File descriptors 3, 4 and 5 supply the filtered model catalog, the router extension and a Git configuration with just the global author name and email. All three are read-only. Repository-specific Git settings still apply. The remaining agent directory is temporary, so Pi can create lock files without access to the host profile.

### Processes, tools and network

The [Bubblewrap options](https://manpages.debian.org/unstable/bubblewrap/bwrap.1.en.html) create separate process and filesystem views. `--share-net` keeps the host network. `--clearenv` removes inherited variables, including credentials. The function supplies a small environment with the current Node.js tools and sets `PI_SANDBOX=1` for the checks below.

The final `--remount-ro /` makes the surrounding filesystem read-only. The project keeps its own writable mount. Writing to `~/hello.txt` or the parent of the project now fails immediately.

The read-only mounts supply system tools, CPU topology, name resolution, TLS certificates and the installed Pi extensions. The function also exposes `uv` and `uvx` when installed in `~/.local/bin`. For another toolchain under your home directory, add only the required tools and include their binary directory in the sandbox’s `PATH`.

Programs can write to private instances of `/tmp` and `/dev/shm`. The launcher also gives npm, Go, Cargo, Gradle and Maven temporary working storage. These caches start empty on every launch and use memory as they grow. Dependencies stored inside the project survive. A build may need to download other dependencies again.

Strata runs outside the sandbox and owns the GPUs. Pi can still read engine metrics over HTTP. Desktop clipboard services, SSH agents and the Docker socket are outside the shared paths. For image input, save the image in the project and refer to it by file name.

## Verify the boundary

Use the disposable repository from [Testing a local coding team](/localllm/setup/pi-team-test/). From its root, run the following in a fresh Bash terminal.

```bash
pi --offline --list-models strata
pi
```

The list should contain the models in your Strata provider. Inside Pi, enter these lines individually. The double exclamation mark runs a shell command without adding the result to the model’s context.

```text
!!printenv PI_SANDBOX
!!test -w /tmp && test -w /dev/shm && echo "Private temporary storage writable"
!!test ! -e "$HOME/.bashrc" && echo "Host shell settings hidden"
!!test -w . && test ! -w "$PI_CODING_AGENT_DIR/models.json" && echo "Project writable, catalog read-only"
!!test "$PI_SANDBOX" = 1 && (set -C; echo "Hello world" > ~/hello.txt)
!!base=$(jq -r '.providers.strata.baseUrl' "$PI_CODING_AGENT_DIR/models.json") && curl -fsS "${base%/}/models" | jq -r '.data[].id'
```

Expect `1`, three confirmation messages, a **Read-only file system** error for `~/hello.txt` and the model IDs. The error is the expected result of the write test. The guard checks the sandbox marker and `set -C` prevents overwriting an existing file.

To check the child session as well, give the coordinator this instruction.

```text
Delegate one check to the developer. Run printenv PI_SANDBOX and
git status --short. Report both results. Do not edit any files.
```

Look for a developer tool call and the value `1`. A clean repository produces no lines from Git. Exit Pi with `/quit` and run `pi --continue` from the same directory to reopen the conversation.

## Update Pi

The sandbox mounts the active Node.js installation read-only. Pi can detect a new release, but `pi update` cannot replace the installed files from inside the sandbox.

Exit Pi with `/quit`. Run both commands from the project directory in the same Bash terminal.

```bash
pi --no-sandbox update
pi --version
```

The Bash function runs only the update outside Bubblewrap. The second command checks the version the sandbox will use. If you have several Node.js versions installed through nvm, each has its own global npm packages.

## Run one session outside the sandbox

When a task requires host access, exit Pi and start a separate session from Bash.

```bash
pi --no-sandbox
```

This first argument belongs to the function. It runs the original Pi executable with your account’s normal permissions and history. The permission change applies to the whole session, including its subagents. For a single privileged operation, you can instead run that command yourself in a separate terminal. The next ordinary `pi` launch uses Bubblewrap again.

Use the unwrapped executable for user-wide package maintenance in a trusted directory. To remove the default sandbox, remove the source line from `~/.bashrc` and run `unset -f pi` in the current Bash session. The project histories remain on disk.
