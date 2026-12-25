Use the same terminal as the server. Create a separate recording profile from the original so you can switch back after collecting the data.

```bash
umask 077
PROFILE="$MODEL/run-record.json"
cp -i -- "$BASE" "$PROFILE"
vi "$PROFILE"
```
