# Artwork scripts

These draw the generated artwork in `static/`. The output is committed, so you only need them to change it.

| Script        | Produces                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------- |
| `drawings.js` | `static/art/tool-settings.svg` and `static/icons/favicon.svg`                                                       |
| `raster.js`   | The grass tiles in `static/lawn/`, and `icon-192.png`, `icon-512.png` and `apple-touch-icon.png` in `static/icons/` |

Run them from the repo root, inside the dev environment, in this order (the app icons use the house from `favicon.svg`):

```sh
node scripts/art/drawings.js
node scripts/art/raster.js
```

`raster.js` needs Playwright's Chromium (`pnpm exec playwright install chromium`) and [`cwebp`](https://developers.google.com/speed/webp/docs/cwebp) on your `PATH`. It prints the contrast of white text on each tile: the 99th percentile should stay at 4.5 or higher, because the launcher's labels sit on the grass.

The other drawings in `static/art/` are drawn by hand. Edit them directly: `tool-week.svg` and `tool-calendar.svg` for the launcher, `area-*.svg` for each kind of area, `event-*.svg` for events, and `yard-*.svg` for the yard as a whole.
