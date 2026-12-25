### Expert placement on one GPU

If some experts stay in system RAM, [record their use](/localllm/setup/server-basics/#expert-profiles) on typical tasks so the engine can put the busiest ones on the card first. Use the [one-GPU profile](#one-gpu) and its tuned copy. Keep separate recordings for Inkling and Tess. Both use the same engine, which resolves file paths from the executable’s directory.

{% include recording-copy.md %}

1. Add `"--expert-profile-save", "../../../../models/{{ include.folder }}/coding.bin"` to `args`. [Start the server](#start-the-server), run the recording workload, then stop it cleanly.
2. Check the file with `ls -lh "$MODEL/coding.bin"`. Return to your tuned copy with `PROFILE="$MODEL/run-tuned.json"` and open it with `vi "$PROFILE"`.
3. Add `"--expert-profile", "../../../../models/{{ include.folder }}/coding.bin"` to `args`. Restart and try a task you left out of the recording. Compare its generation speed with the original profile.

The recording also gives the engine an initial count of how often each expert was used. If the new workload is different, try `"STRATA_INK_PROFILE_SEED": "0"` in `env`. The engine uses the recording to place the weights at startup, then starts counting again from zero.

### When editing a message causes a long wait

If you edit the end of a text prompt, the engine can resume from a checkpoint before the edit. The profiles set `STRATA_INK_REWIND_CKPTS=4` to keep up to four of these positions near the end. They last while the engine is running.

`STRATA_INK_REWIND_EVERY` sets the spacing in tokens. The default is 1,024 and the minimum is 64. Reducing the spacing puts checkpoints closer to recent edits but covers less history. Increasing it helps with edits further back. Repeat the same edit and compare the number of reused tokens and the wait for the next answer.

### When the GPU waits for weights or another card

Change one variable at a time in `env`. For a single GPU with some experts in system RAM, try `STRATA_INK_HYB_PF_XVISIT=1` on a long prompt. While the GPU processes one layer, the engine starts copying weights for the next. Check whether the first token arrives sooner.

The following options apply to a [two-GPU layer split](/localllm/setup/server-basics/#layer-parallelism).

- **Slow model loading.** `STRATA_INK_LS_DIRECT=1` assigns layers to cards before uploading the weights. This can avoid an initial copy to the wrong card. Measure startup time separately from the first request.
- **Slow prompt processing.** `STRATA_INK_LS_PF_PIPE=128` divides a 512-token chunk into four pieces. While the second card finishes one piece, the first can start the next. Check time to first token. Chunks of 128 tokens or fewer leave no work to overlap.
- **Too little room for experts.** The example grows its KV cache as needed. Leave `STRATA_INK_LS_KV_FIRST` unset with that configuration. If incremental growth is disabled, `STRATA_INK_LS_KV_FIRST=0` gives experts priority over reserving space for the full conversation. Test the longest prompt you expect to use, since the cache will need room later.
- **Slow generation with a long history.** With no drafter loaded, `STRATA_INK_LS_TC=1` lets eligible GPUs use Tensor Cores for attention. This requires an FP8 cache with capacity for at least 65,536 positions, one active slot and single-token steps. Check the log for `has no effect in this run` before comparing tokens per second.
- **Repeated passages of code.** With one request at a time, `STRATA_INK_LS_LOOKUP=1` lets both stages check token sequences proposed from earlier text. It needs no separate draft weights. Try a code edit that copies existing lines and compare the time to finish the edit.
