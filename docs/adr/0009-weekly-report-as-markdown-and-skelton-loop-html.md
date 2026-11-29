# 0009. Write the report as markdown plus an HTML page that redraws Skelton's loop

## Status

Accepted. HTML added in `197b161` (2026-11-09); redrawn as a wave in
`4d25216` and as Skelton's loop in `dc3217e` (2026-11-13).

## Context

`197b161` added a dark HTML page "in Capture's style" beside the markdown.
`4d25216` reshaped it after Skelton's diagram and added the "Not yet tracked"
list; it moved the HTML file to the instance name `weekly-html` because
"current swamp refused two files named weekly in one run". `dc3217e` laid the
stages out as on page 69: legend on the left, 0 bottom left, up to 1 and 2,
down through 3 to 5, back through 6 to 0. The 2026.11.12.1 review led
`report` to render both files before writing either.

Why the page follows Capture's style (Mark, 2026-11-29): harvester is part of
the Puddleworks products, which are all similar, open source and commercial
alike. Capture is one of those products.

## Decision

`report` writes `report` (instance `weekly`, markdown) and `reportHtml`
(instance `weekly-html`, HTML). The HTML page shows each tracked extension by
name at its stage, open calls at stage 0, deferred and declined extensions
labelled where they stand, and other extensions in your collectives under
"Not yet tracked", outside the loop. Screens under 1280 px get a vertical
list. `examples/preview.ts` serves the real renderer with fictional data.

## Consequences

- Anyone reading the old HTML instance `weekly` has to switch to
  `weekly-html`.
- A failed render writes neither file.
- The team and platform bands are context only; Harvester doesn't record which
  team or platform an extension belongs to.
