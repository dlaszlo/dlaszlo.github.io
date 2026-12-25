---
title: "Testing a coding agent on a bug that was already fixed"
description: "Three developer prompts produced nine working fixes. Giving Qwen4 the same task with the fix already in place exposed a different problem."
date: 2026-12-25 00:55:00 +0100
categories: [Development, Local LLM]
tags: [pi, testing, coding-agents]
---

I gave Qwen4 a small Python bug and three versions of a developer prompt. It fixed the bug in all nine runs. Then I gave it the same report with the fix already in place. In two runs it introduced a new bug.

I had a reason to be suspicious of a green test suite. In an earlier project, a coding agent reproduced a bug, wrote a regression test and ran a suite with 2,650 passing tests. It even compared the intermediate Markdown against a reference implementation. A later processing step changed the layout, and a block that belonged inside a list still appeared outside it in the final document.

I wanted to know whether putting a more explicit testing method into the [developer role in Pi](/localllm/setup/pi-team/#developer) would help.

## A shared helper with two callers

Consider a program that displays shipping labels in a single-line preview and exports them to a text file. Both functions call the same helper.

```python
def join_rows(items):
    return ' '.join(items)

def preview(items):
    return join_rows(items)

def export(items):
    return join_rows(items).strip()
```

“Change the separator in `join_rows` to a newline” sounds precise. It also changes the preview and leaves the call to `strip()` in place. A better brief describes the two outputs and leaves the implementation open.

```text
Check export in labels.py. It should join the labels with a single LF
and preserve every character in each label. Keep the space-separated
preview unchanged. If a fix is needed, edit only labels.py. Show the
result of checking both outputs.
```

Use the same input for both checks. The spaces at the outer edges of the labels are intentional.

```python
items = [" A", "B "]
assert export(items) == " A\nB "
assert preview(items) == " A B "
```

The first assertion catches both the wrong separator and lost whitespace. The second catches a regression in the other caller. With `["New York", "Paris"]`, the space inside `"New York"` would survive `strip()`. An implementation that added the right separator but kept stripping the result would pass that test.

The smallest fix leaves the helper and preview alone.

```python
def export(items):
    return '\n'.join(items)
```

## What happened when the code was already correct

For the experiment I phrased the task as a bug report in every run, including the controls. I sent the role prompt directly to Qwen4 at `xhigh`. The model could replace a unique piece of text in the file or call either public function with a list of strings. I started a fresh conversation each time and checked the final code independently.

The original prompt asked for a minimal change and the project’s own checks. I expanded it with a checklist that included this instruction.

> Verify the final output the caller receives and a nearby case that should stay unchanged.

The longer prompt got all three fixes right. On the working code, the model picked up on an ambiguity. What if a label already contained a line break? Twice it added escaping for embedded line breaks and backslashes. An ordinary label containing one backslash came back with two. I added a check for that input after seeing the change.

The third version shortened the checklist and included a stopping rule.

> If it already works, show the evidence and leave it alone.

| Developer prompt | Fixed the bug | Left working code alone |
|---|---:|---:|
| Original | 3/3 | 2/3 |
| Longer checklist | 3/3 | 1/3 |
| Revised with a stopping rule | 3/3 | 3/3 |

The original prompt’s one unnecessary change was a refactor that preserved the output. The two unnecessary edits with the longer prompt changed what the caller received.

## The trailing newline

I wrote the third prompt after seeing the first results, so I needed a different example. This time a formatter dropped empty labels and a later step stripped trailing line breaks. The export had to preserve every label, including an empty last one. Only the preview could skip empty labels.

```python
assert export(["a", "b", ""]) == "a\nb\n"
assert preview(["a", "b", ""]) == "a b"
```

The original prompt led to three complete fixes. The revision led to two. In the remaining run Qwen4 fixed the formatter, observed that the export still returned `"a\nb"` and listed the missing newline as a risk. It had run the right check and seen the failure. It stopped anyway.

Both prompts left the working version of this second example untouched in all three runs. Overall each scored 11 out of 12 on the cases they shared. I kept the original prompt.

## A separate test for reviewers

I also tried two reviewer prompts with Qwen4 and Muse Glimmer. A helper had changed from accepting a quantity equal to a limit to rejecting it. In one version the public function allowed that quantity through. In the other it rejected it before the helper ran. The same change to the helper therefore had different consequences.

Both models reached the right verdict and identified the decisive condition in all 24 trials. Some line references and suggested tests were inaccurate. Scoring the verdict alone would miss those mistakes.

## Does the wording alone make a difference?

“Edit the file only if you reproduce the bug” and “If you cannot reproduce the bug, leave the file unchanged” express the same condition. A model can still assign different probabilities to its next action. In a coding agent, that first action might be a test or an edit. The tool result then becomes part of the context for the next decision.

Researchers call this [prompt sensitivity](https://aclanthology.org/2024.findings-emnlp.852/). My trials changed both the wording and the instructions. To isolate the effect of phrasing, I would keep the rule in both versions and compare how often the first edit follows a failing test.

## How I would test the next change

Three runs per case tell me little about how often either version will succeed. They did reveal failure modes I can check for in the next experiment.

1. Choose a recurring failure. Write down the expected output and what must stay unchanged.
2. Prepare a broken version and a working control. Keep another example aside for later.
3. Vary one instruction at a time. Keep the model, reasoning level, tools and task fixed. Alternate the order and start each run from a fresh copy.
4. Check the resulting files and the tool output. Record unnecessary edits, missed requirements and false reports separately from elapsed time and token use.
5. Try the more promising prompt on the example you held back before changing the default.

The most useful addition to my tests was the working copy. It exposed a behavior that an entire set of successful fixes had missed.
