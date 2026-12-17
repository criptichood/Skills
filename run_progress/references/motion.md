# Motion

All of this sits inside the card. None of it changes row height.

## Open and close

The scrim fades. The card fades, scales from 0.97 to 1, and moves up 10 pixels. Duration 0.22 seconds. Reverse it on close.

## Bridge

A hairline track between the source node and the result node. A 40-pixel luminous segment travels from -40% to 140% on a loop of 1.4 seconds, ease-in-out. A small arrow sits on the track and does not travel.

The percent bar eases its width over 0.4 seconds. It starts near 8% before the first real percent, then follows the server.

## Active row

One highlight is shared across the list (`layoutId` on a single overlay). When the stage index changes, that highlight springs to the new row: stiffness 280, damping 30. The highlight is an inset fill, emerald at about 7% opacity, with an emerald border. It is `pointer-events-none`.

On top of that fill, only while the row is active:

| Layer | Travel | Duration | Notes |
| --- | --- | --- | --- |
| Primary sweep | x from -65% to 185% | 2.3s loop, ease-in-out | 55% of the row wide, skewed -16 degrees, emerald wash |
| Second crest | x from -75% to 195%, opacity 0.3 to 0.85 to 0.3 | 2.3s loop, delay 0.65s | 38% wide, teal, same skew |
| Body swell | opacity 0.15 to 0.45 to 0.15 | 2.0s loop | Full-row gradient, no travel |
| Bottom crest | x from -60% to 190% | 2.3s loop | 2-pixel line, 48% wide |

The beacon beside the title is two rings. Each scales from 0.65 to 1.9 and fades out, 1.7 seconds, ease-out. The second ring waits 0.75 seconds. A spinner sits in the center and does not scale.

Three bars beside the word Active scale on Y from 0.35 to 1 to 0.35, 1.05 seconds, origin at the bottom, delays 0, 0.2, and 0.4 seconds.

## What not to add

- Do not play a click or impact when a stage changes. The sweep is the signal.
- Do not grow the active row, add a second subtitle line, or animate height.
- Do not restart the sweep from zero in a way that jumps. The loops run while the row is active and unmount with the highlight when the stage moves on.
