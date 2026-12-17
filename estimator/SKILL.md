---
name: Estimator
description: Build a construction estimate intake that turns a PDF, photos, or a spreadsheet into a trade takeoff. Use when creating an estimator, a company variant of an estimator, a new-estimate form, model choice, trade exclusions, or the handoff from an uploaded file to analysis. Covers the optional fields, the default model, companion suggestions, trade presets, and staying on the upload screen when a file has no construction scope.
---

# Estimator

A company variant changes rates, cost codes, and wording. It keeps this intake. The live-run overlay is a separate skill, `run_progress`, because the same motion is used outside estimating.

Read this file first. Load the reference that matches the task.

| Reference | Use when |
| --- | --- |
| `references/intake-flow.md` | Building or changing the create-estimate screen |
| `references/models-and-scope.md` | Model choice, instructions, companion lines, trade presets |
| `references/source-gate.md` | A file that is not construction work |

## What is in this package

Nothing here is tied to one repository. Copy the behavior into the variant you are building.

```
estimator/
├── SKILL.md
├── README.md
└── references/
    ├── intake-flow.md
    ├── models-and-scope.md
    └── source-gate.md
```

## The one rule

**The uploaded file is the estimate. Every other control is optional, and the screen says so.**

Name, client, location, description, model, instructions, companion suggestions, and trade exclusions can all be left alone. The run still starts. Argon is already selected and marked Default.

## Workflow

1. **Open a new estimate** from the job list. The address bar keeps that place so a refresh does not drop back to the list.
2. **Accept one source.** A PDF, photos (png, jpg, jpeg, webp), or a spreadsheet (xlsx, xls, csv). Reject a wrong type, a mix of types, or an empty sheet. Keep the chosen file visible, including after a rejection, so the user can see the name and replace it.
3. **Leave the optional fields empty** unless the user fills them. Location can be filled from the file. Description is one sentence.
4. **Leave the model on Argon.** Show Argon first, with a Default mark. Carbon and Hydrogen are the other choices. The help text says the choice is optional, the models differ by how deeply they reason, and a busy model is retried on another of the three.
5. **Leave instructions blank** unless the user wants the run to skip, add, or focus on something.
6. **Leave companion suggestions off.** Turn them on only when the file is missing materials a trade still needs. Those lines are suggestions, and the user can add lines after the estimate exists.
7. **Start from all trades.** Presets are All Trades, Core 4 Trades, No Electrical, Roofing Only, and Concrete Only. A preset both excludes trades and writes the matching instruction. The user can still tap a single trade.
8. **Analyze.** One read of the file produces one line per real construction scope item. Do not pad a trade out to a fixed line count.
9. **If the file has no construction scope,** stay on the upload screen, keep the file selected, and say so in a dialog that follows light and dark mode. Do not create an estimate.

Pair the wait with `run_progress`. The form stays underneath the overlay.
