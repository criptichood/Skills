# Progress events

The server owns the stage list. The overlay only displays the latest event. An event replaces the previous one. It does not stack.

## Shape

| Field | Role |
| --- | --- |
| `stage` | One id from the ordered list |
| `progressPercent` | 0–100, the bar and the header percent |
| `detailMessage` | The active row's subtitle. Other rows do not show it. |
| `documentKind` | Changes the source icon and the standing stage titles |
| `documentKindLabel` | Short label under the file name |
| `pageCount` | Pages or sheets, when known |
| `detectedProjectTitle` | Optional name found in the file |
| `detectedTrades` | Optional ids found so far |
| `extractedItemCount` | Lines written so far. The result node shows this. |
| `ledgerLineCount` | Structured rows written so far |

Missing counts stay at zero. The result node then shows the groups the user already chose, not a fabricated tally.

## Estimate stages

Use these ids, in this order, for a construction takeoff. Another product replaces the ids and the standing titles. It keeps the event shape and the motion.

| Order | Id | Standing title |
| --- | --- | --- |
| 1 | `engine_init` | Starting the engine |
| 2 | `doc_scan` | Reading the file |
| 3 | `trade_check` | Checking scope |
| 4 | `extracting_items` | Extracting lines |
| 5 | `finalizing` | Reconciling the result |

`documentKind` may retitle a stage without changing its id. Plans talk about sheets and quantities. A single-trade bid talks about that trade. A schedule talks about pages and pricing.

## Clock

Start a one-second elapsed clock when the overlay opens. Show it next to the model name and the percent. Do not derive the percent from the clock. Stop the clock when the overlay closes.

## Failure and empty results

Close the overlay when the run ends. A failure uses the app's error notice, not a new stage. A file with nothing to extract uses the product's own empty-result path. For an estimate, that path is the source gate in the `estimator` skill: stay on the form, keep the file, explain it.
