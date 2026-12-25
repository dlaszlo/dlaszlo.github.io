## Verify the loaded model

Keep the server running. These tests connect directly to Strata on `127.0.0.1:8095` without an API key. If llama-swap manages this model, use the [router tests](/localllm/setup/llama-swap/#send-the-first-request) on port `18080`.

In a second terminal, check the model ID, the 256K context window and the generation defaults.

```bash
base=http://127.0.0.1:8095
model={{ include.model }}

curl --noproxy '*' -fsS "$base/v1/models" |
  jq -e --arg model "$model" '.data[0] | .id == $model and .context_length == 262144'

curl --noproxy '*' -fsS "$base/props" | jq '.default_generation_settings.params'
```

The first check must print `true`. Compare the [server defaults](/localllm/setup/server-basics/#which-sampling-values-apply) with [Context and sampling](#context-and-sampling). Shared Chat settings can override the profile. Fields left to the engine can be absent.

### Text request

{% include chat-request.md port=8095 model=include.model %}

Expect `42` and a finish reason of `stop`. If the answer is empty and the reason is `length`, increase `max_tokens` to allow for reasoning.

Check the loaded engine after the first response. Both checks should print `true`.

```bash
base=http://127.0.0.1:8095
curl --noproxy '*' -fsS "$base/health" |
  jq -e '.loaded and {% if include.text_only %}(.images | not){% else %}.images{% endif %}'

curl --noproxy '*' -fsS "$base/v1/models" |
  jq -e '.data[0].architecture.input_modalities | sort == {% if include.text_only %}["text"]{% else %}["image", "text"]{% endif %}'
```

{% if include.text_only %}Comet accepts text only.
{% else %}### Image request

Encode the Strata icon as a single line of Base64 and send it in the request.

{% include chat-request.md port=8095 model=include.model image=true %}

The answer should describe three horizontal bars on a dark background, with a longer green bar between two white ones.
{% endif %}

For coding clients, also [test a structured tool call](/localllm/setup/server-basics/#check-a-tool-call) while this profile is loaded.

### Check GPU placement

After the first reply, match the engine PID to the card UUIDs. With one GPU the engine should appear on the selected card. With two, look for the same PID on both.

```bash
nvidia-smi --query-gpu=index,name,uuid --format=csv
nvidia-smi --query-compute-apps=gpu_uuid,pid,used_memory --format=csv
```

Press **Ctrl+C** in the server terminal and wait for it to exit before switching profiles. You can now try [performance tuning](#performance-tuning) for the layout you just checked.
