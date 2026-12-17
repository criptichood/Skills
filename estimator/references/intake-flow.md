# Intake flow

## Screens

1. Job list. A button opens a new estimate.
2. Create. Two steps on a narrow screen: File & Details, then Trade Scope. On a wide screen both are visible, trades beside the form, Analyze pinned where it can be reached without scrolling the trades away.
3. The estimate, after a run that found construction scope.

Refresh stays on the open screen. The job list, the new-estimate screen, and an open job each have their own address.

## Source

One file, or a set of photos of the same kind.

| Accept | Reject |
| --- | --- |
| PDF | Any other type |
| png, jpg, jpeg, webp | A mix of types in one drop |
| xlsx, xls, csv | A spreadsheet with no data rows |

The drop zone names those types. After a bad file, the name stays in the slot.

## Fields the user can skip

| Field | Behavior |
| --- | --- |
| Estimate name | A placeholder is enough to start. The user changes it when they want a job name. |
| Client | Optional. Leave blank. |
| Project location | Optional. Shown on the estimate. Blank lets the file fill the address. |
| Description | Optional. One sentence, kept with the estimate. |

Numbers the user types later (quantities, rates, percents) use a plain decimal field: the value can be cleared, and the field does not use spinner arrows.

## What a variant may change

- The company name, trade labels, and cost codes.
- Hourly rates, once a company rate book is connected. Until then, say the rates are planning allowances.
- The cost library, once it comes from the company cost-code library. Until then, say the library is a stand-in.

## What a variant keeps

- The file types and the optional-field behavior.
- Argon as the default model, listed first.
- Companion suggestions off.
- The five trade presets.
- One line per real scope item.
- Staying on the upload screen when the file is not construction work.
