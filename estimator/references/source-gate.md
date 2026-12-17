# Source gate

The file-type check happens first. After that, one model read decides whether the pages, photos, or rows are construction work. Do not add a second read whose only job is to accept or reject the file. Do not reject from a keyword list: a cover page, or the word "construction", is not enough, and a later page may be the real scope.

## During the read

- Read every page, photo, or row.
- Skip pages that are not construction.
- Build lines only from construction scope.
- One line for each real scope item. No fixed count per trade.
- Spreadsheet rows use the cells that are there. Skip blank rows, headers, and subtotals.

## When nothing is construction

Return an empty takeoff and a short note. The client does not create a job. The upload screen stays up, the file stays selected, and a dialog explains it.

The dialog follows the app theme. If the app marks dark mode on a wrapper rather than on the page root, a dialog that portals to the document body must carry that same mark or it renders in the wrong theme.

Two notes, used as written when they match the case:

- The file does not look like construction work. Check that the right document was uploaded, then try again.
- No construction quantities could be read from this file. Check the pages and try again.

## When some of it is construction

Keep the construction pages. Drop the rest. A large PDF may already be read in page batches. Merge the batches that have construction lines. A batch with nothing to take off adds nothing.

## What this gate does not touch

Adapting a past estimate is a different path. Do not force that path through the construction-or-not verdict.
