---
title: "Testing a local coding team in Pi"
short: Test the team
description: "Trace a one-line pricing bug, delegate a fix, review the result and verify the tests independently."
date: 2026-12-24 23:42:00 +0100
step: 32
stage: pi
permalink: /localllm/setup/pi-team-test/
---

{% include chapter.html %}

This exercise uses a new directory, Git and Python’s standard library. The [agent definitions](/localllm/setup/pi-team/) apply to it automatically. The tests specify the required behavior. Git gives you a baseline for checking what the developer actually changed.

## Create a failing example

In a shell, create a new directory. Use a different name if `pi-team-test` already exists.

```bash
mkdir pi-team-test && cd pi-team-test
git init -q

cat > price.py <<'PY'
def total_cents(prices):
    return sum(prices) + 1
PY

cat > test_price.py <<'PY'
import unittest
from price import total_cents


class PriceTest(unittest.TestCase):
    def test_empty(self):
        self.assertEqual(total_cents([]), 0)

    def test_pair(self):
        self.assertEqual(total_cents([17, 25]), 42)
PY

git add price.py test_price.py
git -c user.name="Pi test" -c user.email=pi@example.invalid commit -qm "Add failing tests and implementation"
python3 -B -m unittest -v
```

Both tests should fail. The function returns 1 for an empty list and 43 for `[17, 25]`. The expected amounts are 0 and 42 cents. The local commit gives `git diff` a baseline and leaves the index clean for the developer’s acceptance checks. The two `-c` options set a test identity for that commit only. `-B` keeps Python from creating bytecode files.

## Ask the scout to investigate

Start Pi from the same directory.

```bash
pi
```

Enter each `/run` line in Pi and wait for it to finish. These commands let you check each role separately. Daily work can start with one request to the coordinator.

```text
/run scout Read price.py and test_price.py. Identify the bug and give the expected totals. Do not edit or run commands.
```

Look for `scout`, `strata/mistral-5-nano` and `high`. The report should point to the extra cent on line 2. Open a second terminal in the same directory and run `git diff`. It should print nothing.

## Let the developer make the change

```text
/run developer Fix total_cents in price.py only. Run python3 -B -m unittest -v. Do not change the tests or commit.
```

The developer should use Qwen4 at `xhigh`. The first call may take longer while llama-swap replaces Nano. With the [Strata display extension](/localllm/setup/pi-status/), look for `[developer]` lines in the chat and Qwen4 in the footer. Press `Ctrl+O` to review tool activity.

In the second terminal, check the change and run the tests yourself.

```bash
git status --short
git diff
python3 -B -m unittest -v
```

Expect ` M price.py` in the status output. Neither assertion should change. The test runner should report two passing tests.

```diff
-    return sum(prices) + 1
+    return sum(prices)
```

## Review the fix

Back in Pi, give Muse the requirement and the exact change. A separate conversation makes it possible to review the code without relying on the developer’s account of the fix.

```text
/run reviewer Read price.py and test_price.py. The only change removed the extra + 1 in total_cents. Check whether each list of integer cents now returns its sum, including zero for an empty list. Give a brief verdict without editing.
```

For an independent check, ask Tess for a counterexample or a gap in the tests.

```text
/run second-reviewer Check price.py against test_price.py. For integer cents, does the function return their sum for every list? Give one missing test case. No edits.
```

Check each finding against the file. A missing test for a refund, for example, is a coverage gap. It becomes a defect in the function only if an allowed input produces the wrong amount.

## Check the other roles

The planner can propose a test without changing the project.

```text
/run planner Read price.py and test_price.py. Plan one test for a negative price representing a refund. Keep it to two sentences. No edits.
```

To exercise image input, copy the Strata icon into the test directory from the second terminal.

```bash
cp ~/strata/app/desktop/src-tauri/icons/128x128.png icon.png
```

Then ask the visual reviewer in Pi.

```text
/run visual-reviewer Read icon.png. Report the number and colors of the horizontal bars. Keep the answer to one sentence.
```

Check for three horizontal bars on a dark background. The outer two are light and the middle one is green. This checks that the agent can open a local image and send it to Muse. It does not test browser control.

## Delegate through the coordinator

The direct commands test each role in isolation. For normal use, write a request in the main conversation. For example, after the fix, ask Nano to delegate one read-only task.

```text
Use the scout subagent once to read price.py and test_price.py. Tell me
which function is under test and the two expected totals. Do not edit.
```

Look for an actual `scout` run followed by the coordinator’s answer. Expect `total_cents`, 0 and 42. A correct answer alone does not demonstrate delegation. If you want to handle the next task entirely in the main session, say so.

## Interpret the result

- **Unknown agent.** Check the exact name in `/subagents` and the `name` field in its Markdown file. Restart Pi after installing the extension.
- **Model unavailable.** Compare the role’s `model` and `thinking` fields with `pi --offline --list-models strata` and the levels offered by Pi for that model. The `strata/` prefix belongs in the role definition.
- **Done with acceptance rejected.** The child finished, but a check on its work failed. A writer can be rejected for files already staged before the run. Inspect `git status --short` and `git diff --cached`. Preserve any pre-existing work. Review the actual diff and test results before deciding what to keep.

For a comparison of the prompts behind these roles, see [Testing a coding agent on a bug that was already fixed]({% post_url 2026-12-25-testing-coding-agent-prompts %}).
