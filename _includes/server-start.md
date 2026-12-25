## Start the server

Use the terminal where you saved the profile. Check the printed filename before sending a request.

```bash
cd ~/strata
echo "$PROFILE"
jq -e 'type == "object"' "$PROFILE" >/dev/null &&
  terminal/.venv/bin/python -B terminal/serve/server.py \
    --engine strata --config "$PROFILE" \
    --host 127.0.0.1 --port 8095 --offline{% if include.lazy %} --lazy{% endif %}
```
