---
title: "Testing a local coding team in Pi"
short: Test the team
description: "Give Pi a pricing discrepancy to resolve, follow the coordinator’s decisions and verify the patch and review."
date: 2026-12-24 23:42:00 +0100
step: 32
stage: pi
permalink: /localllm/setup/pi-team-test/
---

{% include chapter.html %}

Start with one request in the main conversation. The [coordinator](/localllm/setup/pi-team/#configure-the-coordinator) decides who investigates and who makes the change. Asking for an independent review gives you a specific handoff to verify.

## Reproduce the discrepancy

Checkout and invoicing disagree by one cent when a customer buys three discounted items. The pricing rule is to apply the discount to the full line amount and round once to the nearest cent, with half cents rounded up.

Run this block in Bash from a directory where you keep test projects. It creates a new Git repository using only Python’s standard library. Choose a different directory name if `pi-team-test` already exists.

```bash
mkdir pi-team-test && cd pi-team-test
git init -q

cat > price.py <<'PY'
def discounted_cents(amount, percent):
    return (amount * (100 - percent) + 50) // 100

def checkout_total(unit_cents, quantity, percent):
    return discounted_cents(unit_cents * quantity, percent)

def invoice_total(unit_cents, quantity, percent):
    return discounted_cents(unit_cents, percent) * quantity
PY

cat > test_price.py <<'PY'
import unittest
from price import checkout_total, invoice_total

class PriceTest(unittest.TestCase):
    def test_single_item(self):
        self.assertEqual(invoice_total(1995, 1, 10), 1796)

    def test_three_items(self):
        self.assertEqual(checkout_total(1995, 3, 10), 5387)
        self.assertEqual(invoice_total(1995, 3, 10), 5387)
PY

git add price.py test_price.py
git -c user.name="Pi test" -c user.email=pi@example.invalid commit -qm "Reproduce invoice rounding discrepancy"
python3 -B -m unittest -v
```

The single-item test passes. The second test reports `5388 != 5387`. The local commit gives you a baseline for inspecting Pi’s changes.

## Give the coordinator one request

Start `pi` in the test directory and send this message.

```text
The invoice is one cent higher than checkout for three items at 19.95
with a 10% discount. Fix invoicing so it rounds once per line. Keep
checkout and the tests unchanged. Run the tests and get an independent
review of the patch. Leave the changes uncommitted.
```

You can leave the investigation and implementation to the coordinator. For a change this small, it may edit the file itself. If it delegates to the developer, the [live display](/localllm/setup/pi-status/) shows `[developer]` lines and the model switches to Qwen4 with the example profiles.

### Check the review

Open `/subagents-fleet` and look for a separate review run after the edit. Select it to inspect the assignment and result. The reviewer needs the pricing rule and the actual change. If the coordinator only checked its own work, the independent review is still outstanding, even if both tests pass.

The arithmetic gives you a way to check the review. Each discounted item costs 1,795.5 cents. Rounding each one to 1,796 cents gives 5,388 cents for three. Rounding the line amount of 5,386.5 cents once gives the correct 5,387 cents.

## Verify the patch

In a second terminal, open the test directory and run the following commands.

```bash
git status --short
git diff
python3 -B -m unittest -v
```

Expect only `price.py` to be modified and both tests to pass. Check that the invoice now uses the same rounding rule as checkout. A fixed one-cent adjustment would break orders where the two totals already agreed.

## When a role fails to start

- **Unknown agent.** Check the exact name in `/subagents` and the `name` field in its Markdown file. Restart Pi after installing the extension.
- **Model unavailable.** Compare the role’s `model` and `thinking` fields with `pi --offline --list-models strata` and the levels offered by Pi for that model. The `strata/` prefix belongs in the role definition.
- **Done with acceptance rejected.** A check on the child’s work failed. Inspect `git status --short` and `git diff --cached` for pre-existing staged changes. Preserve them while investigating.
