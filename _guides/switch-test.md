---
title: "Testing checkpoint restoration through llama-swap"
short: Checkpoint test
description: "Switch from Nano to Qwen4 and back to distinguish a model restart from a successful prompt restore."
date: 2026-12-24 01:45:00 +0100
step: 24
stage: routing
permalink: /localllm/setup/switch-test/
---

{% include chapter.html %}

This chapter uses the Nano and Qwen4 profiles. You can substitute any two models from your `models/config.yaml`.

The [model switching test](/localllm/setup/llama-swap/#switch-between-nano-and-qwen4) checks which engine answers each request. To test whether Nano reuses earlier work, keep the same conversation key and prompt across a switch and compare the number of cached tokens.

## Reserve a conversation slot

Use the [private directory](/localllm/setup/checkpoints/#prepare-private-storage) and [router configuration](/localllm/setup/llama-swap/#route-requests-to-nano) from the previous chapters. Run this manual test before enabling [automatic slots in Pi](/localllm/setup/pi-checkpoints/). Stop the [user service](/localllm/setup/llama-swap/#optional-manual-start-with-systemd) with `systemctl --user stop strata` or press **Ctrl+C** in the foreground router terminal. Wait for Strata to exit before reserving slot 0.

```bash
cd ~/strata
PYTHONPATH=terminal terminal/.venv/bin/python -B - <<'PY'
from pathlib import Path
import secrets
from serve import nc_sessions

root = Path("state/sessions/router")
with nc_sessions.locked(root) as fd:
    if any(root.glob("*.lease")):
        raise SystemExit("A conversation already owns a slot. Stop the test here.")
    nc_sessions.write(fd, "0.lease", secrets.token_hex(16).encode("ascii"))
    st = (root / "0.lease").stat()
    print(f"{st.st_mode & 0o777:o}", st.st_size, root / "0.lease")
PY
```

Continue only if you created the lease in this step. Expect `600 32 state/sessions/router/0.lease`. The 32 bytes encode a random 16-byte identifier. The engine writes its checkpoint separately when it has a reusable prefix.

## Run the switch test on loopback

In the first terminal, start llama-swap with the same `models/config.yaml`. The loopback listener needs no API key. The lease identifies the test conversation and stays on this machine.

```bash
cd ~/strata
llama-swap -config models/config.yaml -listen 127.0.0.1:18080
```

In a second terminal, send the same request to Nano, Qwen4, Nano and Qwen4. For another pair, change `a` and `b` below. Comet receives only the text.

The `--rawfile` option lets `jq` read the private lease directly. The request travels through a pipe to `curl`. Keep request logging disabled. The repeated word puts several hundred tokens after the picture, making it easier to distinguish reuse of the image and text from a hit on the chat template alone.

```bash
cd ~/strata
base=http://127.0.0.1:18080
a=mistral-5-nano
b=qwen4-35b-a3b-ud-q4_k_xl

icon=$(base64 -w0 app/desktop/src-tauri/icons/128x128.png) &&
for model in "$a" "$b" "$a" "$b"; do
  jq -n --arg model "$model" --arg icon "$icon" --rawfile key state/sessions/router/0.lease '
    {
      model: $model,
      prompt_cache_key: ("nc-" + $key),
      messages: [{role: "user", content: [
        if $model != "comet-60b-a12b" then
          {type: "image_url", image_url: {url: ("data:image/png;base64," + $icon)}}
        else empty end,
        {type: "text", text: ((" data" * 640) + " Answer with one word.")}
      ]}],
      temperature: 0, max_tokens: 4, stream: false
    }' |
    curl --noproxy '*' -sS --fail-with-body "$base/v1/chat/completions" --json @- |
    jq -e --arg model "$model" 'if .error then error(.error.message) else .usage end |
      {model: $model, cached: .prompt_tokens_details.cached_tokens, total: .prompt_tokens}' || break
done
```

Each line shows the model ID, the number of cached prompt tokens and the total prompt length. The test requests just four output tokens because it measures prompt reuse. A finish reason of `length` is expected.

### Read the results

The first request to each model should report zero cached tokens. On the second visit to each model, look for a large positive count. The model still reads the part of the prompt after the saved boundary. A matching answer alone cannot establish that a restore occurred.

### Results for all eight models

The two-GPU test used four pairs in the order shown below. Each pair followed the same A → B → A → B sequence with slot 0. Seven models received the Strata icon followed by the repeated text. Comet received only the text. All eight engines wrote private checkpoint files with mode `600`.

| Model | First request | After switching back | Checkpoint size |
|---|---:|---:|---:|
| Nano | 0 of 690 | 555 of 690 | 32.7 MiB |
| Qwen4 | 0 of 685 | 681 of 685 | 134.0 MiB |
| Ornith | 0 of 673 | 665 of 673 | 70.2 MiB |
| Inkling 2 Mini | 0 of 679 | 678 of 679 | 69.2 MiB |
| Tess 4.5 | 0 of 679 | 678 of 679 | 69.2 MiB |
| Muse Glimmer | 0 of 852 | 844 of 852 | 54.3 MiB |
| Comet | 0 of 661 | 653 of 661 | 168.6 MiB |
| Hy4 Flash | 0 of 688 | 687 of 688 | 57.8 MiB |

The input counts differ because each model formats and tokenizes the conversation independently. Compare each model with its own first request.

### Check conversation isolation and image changes

In a separate Nano test, slot 0 already held a checkpoint. A second conversation in slot 1 sent the identical image and text and reused **0 of 690** tokens. Back in slot 0, adding a follow-up turn reused **555 of 697** tokens. Retiring slot 1 removed its checkpoint and left the lease for slot 0 intact.

Replacing only the image in that follow-up request reduced reuse to **0 of 697** tokens. The text after the image was identical, but its cached state depended on the original image.

### Inspect the checkpoint files

To inspect the files during the Nano and Qwen4 test, run this command in a third terminal from the checkout root.

```bash
find state/sessions/router -maxdepth 1 -type f \
  \( -name '*.ncp' -o -name '*.state' \) -printf '%m %s %f\n'
```

Nano uses `0.ncp`. Qwen4 uses a name beginning with `0.qwen4.` and ending in `.state`. The current engine consumes its file on a successful restore and can write a new checkpoint when it exits. After the fourth response, Nano's file should be present while Qwen4 is running. Stop llama-swap with **Ctrl+C** and wait for Qwen4 to exit before inspecting both files.

## Retire the test conversation

After llama-swap and its engines have exited, revoke the lease you created in this test. This removes the checkpoints for slot 0 across all models. Run this only while slot 0 still belongs to the test conversation.

```bash
cd ~/strata
PYTHONPATH=terminal terminal/.venv/bin/python -B - <<'PY'
from pathlib import Path
from serve import nc_sessions

root = Path("state/sessions/router")
with nc_sessions.locked(root) as fd:
    nc_sessions.retire(fd, 0)
    nc_sessions.prune(fd)
PY
```

Empty lock files can remain in the directory. They contain no conversation data. To repeat the test, [reserve a new slot](#reserve-a-conversation-slot) and reuse the same router configuration.

If you stopped the [user service](/localllm/setup/llama-swap/#start-and-check-the-service) for this test, run `systemctl --user start strata` to restore your usual listener.
