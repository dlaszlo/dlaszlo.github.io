In the server terminal, keep the original profile in `BASE`. The command below creates `run-tuned.json` or `run-dual-tuned.json` for the layout you tested. If you already have a tuned copy, answer **n** to keep your edits.

```bash
PROFILE="${BASE%.json}-tuned.json"
cp -i -- "$BASE" "$PROFILE"
vi "$PROFILE"
```
