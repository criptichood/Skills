---
name: Run Progress
description: Show a long AI run as a live overlay while the form stays put. Use when a model is reading a file and the screen should show the source, the result filling in, ordered stages, and the latest server line on the active stage. Covers the document-to-result bridge, the fixed-height stage rows, and the water-ripple sweep that moves with the active stage. Use it for an estimate run or for any other job with the same shape.
---

# Run Progress

The overlay is a status surface for a run that takes long enough to watch. It is not a second form. The screen underneath stays mounted.

This skill is the add-on for that motion. The construction intake that starts the run is the `estimator` skill. Use this one anywhere a source is turning into a structured result.

Read this file first. The motion values are in `references/motion.md`. The event contract is in `references/progress-events.md`.

## The one rule

**The row heights never change, and the percent comes from the server.**

A new detail line replaces the subtitle of the active row. It does not add a row, wrap the row taller, or move the stages. The elapsed clock is local. The percent, the stage, and the counts are whatever the run last reported.

## Layout

One centered card on a dim, blurred page.

1. **Bridge.** Source node, a traveling mark, result node. The source shows the file name and what kind of document it is. The result shows the live counts (items, groups) as soon as the server has them.
2. **Percent bar.** Width follows `progressPercent`. Ease the width. Do not fake the number with a timer.
3. **Stage list.** A fixed order. Each row is one height. Completed, active, or pending.
4. **Footer.** A quiet "live" label and the same percent.

The active row is the only one with the sweep. Completed rows show a check and the word Complete. Pending rows are dim and say Pending. The active subtitle is the server's latest detail line when one exists. The other rows keep their standing subtitle.

## Motion

- The card fades and rises a few pixels when it opens. It does not slide in from off screen.
- A short luminous segment travels along the bridge for as long as the run is open.
- The active-row highlight is one shared element that springs from the previous stage to the next. It does not crossfade a new box on each row.
- The sweep, the crest, and the beacon are absolutely positioned and ignore the pointer, so they cannot change layout.
- Stage rows do not unmount when the stage changes. The highlight moves. The text swaps inside the same line.

Exact durations, eases, and the sweep geometry are in `references/motion.md`.

## Events

The client renders `references/progress-events.md`. It does not invent stages. If the server has not spoken yet, the first stage is current and the percent sits at the low start value the event shape already defines.

## Accessibility

The overlay is `role="status"` and `aria-live="polite"`. Decorative sweeps are hidden from the accessibility tree. The stage titles and the detail line are the thing a screen reader gets.

If the card is portaled outside the themed page root, the portal root carries the same theme class as the app. Otherwise light and dark diverge.
