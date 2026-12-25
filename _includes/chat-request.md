```bash
{% if include.image %}cd ~/strata
{% endif %}base=http://127.0.0.1:{{ include.port }}
model={{ include.model }}
{% if include.image %}icon=$(base64 -w0 app/desktop/src-tauri/icons/128x128.png) &&
{% endif %}curl --noproxy '*' -sS --fail-with-body "$base/v1/chat/completions" \
  --json @- <<EOF | \
{% if include.image %}  jq -r '.error.message // .choices[0].message.content // .'
{
  "model": "$model",
  "messages": [{"role": "user", "content": [
    {"type": "text", "text": "Describe the shapes and colors in this icon."},
    {"type": "image_url", "image_url": {"url": "data:image/png;base64,$icon"}}
  ]}],
  "max_tokens": 2048,
  "stream": false
}
{% else %}  jq '.error // (.choices[0] | {answer: .message.content, finish_reason})'
{
  "model": "$model",
  "messages": [{"role": "user", "content": "Return only the integer result of 17 + 25."}],
  "max_tokens": 2048,
  "stream": false
}
{% endif %}EOF
```
