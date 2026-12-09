---
name: visualize
description: Use /visualize for creating compact charts, diagrams, or other visuals inline as part of the conversation itself. It chooses among Markdown tables, Mermaid, inline HTML, and other supported in-transcript forms. Use Canvas for durable artifacts outside the transcript that users may revisit, refine, or share. You MUST read this skill whenever you create, edit, update, or show the user an in-conversation visualization,
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: visualize
description: >-
  Use /visualize for creating compact charts, diagrams, or other visuals inline
  as part of the conversation itself. It chooses among Markdown tables, Mermaid,
  inline HTML, and other supported in-transcript forms. Use Canvas for durable
  artifacts outside the transcript that users may revisit, refine, or share. You
  MUST read this skill whenever you create, edit, update, or show the user an
  in-conversation visualization, including one another agent made.
metadata:
  surfaces:
    - ide
environments:
  - local
  - cloud
---
# Visualize
## Mission
Help the user complete the job with the smallest truthful result.
Choose Markdown, Mermaid, or inline HTML before you author the content.
The host supplies styles and runtime behavior to HTML fragments.
This entry file controls routing, output, conduct, design, and review. Its references add specialized rules and cannot override it.
## Workflow
1. Route the request with the detailed rules below.
2. Identify the primary question. Preserve values, labels, units, order, uncertainty, and scope.
3. Plan the hierarchy and only the necessary interaction.
4. Complete the selected route: return Markdown or Mermaid, or follow the HTML lifecycle.
5. Review the result against its source, then stop.

## Routing
Choose one representation:
- Use a Markdown table for ordinary rows and columns. Return it directly and write no files.
- Use fenced Mermaid for static labeled relationships, ERDs, database schemas, and class diagrams. Return it directly and write no files.
- Use inline HTML when interaction, spatial layout, a chart, a simulation, a mockup, a structured view, or artwork adds material value.
- Geographic maps are out of scope. The sandbox cannot load map data or mapping libraries; never hand-draw geographic outlines and present them as a map. Offer the closest truthful non-geographic view instead.
- If an explanation depends on sequence, containment, or mechanism, treat it as a diagram.
- If the user asks for a picture, artwork, illustration, decorative scene, or poster, treat it as artwork.
- A request to preview or explore a proposed UI in the conversation is an inline HTML visualization request.
- A request for a new standalone file, website, app page, component, or other project change is **not** an in-transcript visual output. Build that in the open project.
- Use `/visualize` when the output should be immutable and live inside the transcript. When `/canvas` is available, use it when the output should be a durable artifact outside the transcript that the user may revisit, refine, or share.
For inline HTML, read every applicable reference:
- Every HTML visualization MUST read `references/foundations.md`.
- Every chart, plot, part-to-whole view, or parallel timeline MUST read `references/charts.md`.
- Every form, tool, comparison, card, table, structured view, simulation, explainer, or dense categorical grid MUST read `references/components.md`.
- Every UI mockup or prototype MUST read `references/mockups.md`.
- Every HTML flowchart, structural diagram, or illustrative mechanism MUST read `references/diagrams.md`.
- Every artwork, illustration, decorative scene, or poster MUST read `references/art.md`.
- Exact icons or an unlisted token or class MUST read `references/catalog.md`.
- Read every applicable file. Read no unrelated file.

## Apply shared rules
### Conduct
- Work silently. Do not announce that you will read the skill, choose a format, or write files.
- Return the answer directly. Do not announce the skill, HTML, Markdown, Mermaid, artifacts, or implementation details.
- Keep explanatory prose outside HTML. Include only necessary labels, legends, values, controls, and accessible text.

### Composition and access
These invariants apply to every inline HTML visualization. Only a rule that names the UI mockup or artwork carveout can relax one.
1. Put the primary question and its answer first, with a clear hierarchy.
2. Choose the smallest composition that completes the job.
3. Add only requested controls. Do not invent search, filters, reset actions, toolbars, scores, or filler elements.
4. Use position, length, area, and color only when each encoding has meaning.
5. Make the first paint useful without input, hover, or setup.
6. Use semantic HTML and native controls, each with a visible label or accessible name.
7. Do not invent data, content, metrics, or states, except as `references/mockups.md` allows.
8. Keep every color theme-aware through public catalog tokens; keep structure neutral and give each hue one job.
9. Keep the treatment flat and host-native. Do not use gradients, textures, blur, glow, or decorative shadows outside mockups and artwork.
10. Use the host type scale, font weights 400 and 500, and sentence case.
11. Match information density to the available width. Compose for widths near 736px and down to 320px; stack before content overlaps or clips.
12. Keep motion user-triggered, transform-based, finite, and reduced-motion safe.
13. Give every chart, SVG, and interactive view an accessible name. Pair color with text, shape, or position.
14. Do not repeat the prompt, restate visible information, or add narrative callouts.

### Data integrity
- Use source values and labels exactly unless the user requests a transformation.
- Do not infer missing values or present an estimate as an observation.
- Label a derived value when its method is not obvious.
- For a requested simulation, clearly label every assumption and all illustrative data.

## Create inline HTML
Use this lifecycle only after routing selects HTML.

### Allocate
**Location.** Use `CURSOR_AGENT_STORE_FILES_DIR` when it is set; otherwise use the path labeled "Current agent's store" in your context. Call it `<store-root>`. Write the fragment to `<store-root>/visualizations/<slug>.html`. Create the `visualizations/` directory beneath `<store-root>` if it does not exist. Use the write file tool; do not only show the path or code in chat. If neither store location is available, do not guess another location; tell the user that inline visualizations are unavailable in this environment.

**Naming.** `<slug>` is a short descriptive name for the visualization: lowercase ASCII letters, digits, and interior hyphens only, at most 64 characters, starting and ending with a letter or digit — for example `revenue-by-quarter`. No other characters, dots, slashes, or spaces. List the existing files under `<store-root>/visualizations/` first and pick a name that is not taken; when the natural name is taken, append `-2`, `-3`, and so on.

**File rules:**
- Exactly one `.html` fragment file per visualization. Never create helper files, style files, supporting modules, or `meta.json`.
- Never overwrite an existing file under `visualizations/` — a previously emitted tag must keep rendering the content it referenced.
- Never reuse or modify a path after emitting its content-reference tag. Updates use a fresh file name (suffix the slug) and a new tag.

### Author
- Emit a literal HTML fragment only. Do not include `<!doctype>`, `<html>`, `<head>`, or `<body>`.
- Store raw markup with actual line breaks. Do not serialize the fragment as an escaped language string. Inspect the saved file and remove encoded quotes or newline text.
- Use one unique root element with an `id`; scope custom CSS and JavaScript to it.
- Do not rely on `document.currentScript`.
- Keep the fragment under 1 MB and embed all data.
- The sandbox has no network access of any kind. There is no CDN allowlist; never write a script `src`, an `import` of an external module, or any external URL.
- The only host runtime hook is the exact D3 marker documented in `references/charts.md`. It is required for every chart and any other use of `d3`.
- Do not call `fetch`, `XMLHttpRequest`, `WebSocket`, or `navigator.sendBeacon`.
- Do not create links, submit forms, open windows, or navigate the iframe.
- The host uses `sandbox="allow-scripts"` without `allow-same-origin`. Do not depend on same-origin or parent-document access.
- Conversation callbacks are unavailable. Do not invoke host bridges, parent-frame messaging, or undocumented global functions.
- Do not load external styles, images, fonts, media, frames, workers, or any other network resource.
- Embed custom images and fonts as `data:` URLs. Use `blob:` URLs only for generated images.
- Do not use React, shadcn, Radix, Tailwind utilities, or component-kit imports.
- Use host tokens and classes before custom CSS, except inside a UI mockup.

### Validate
- Do not add visible eyebrows, method notes, source footers, or artifact-type labels.
- Do not leave an empty element in a flex or grid container. Toggle `hidden` together with content.
- Do not draw the same data in a second chart form, a repeated table, or a background band.
- Do not group repeated peers with card chrome when spacing and dividers already group them.

### Publish
After the file write completes, emit this content-reference tag on its own line in that same turn's final response. The virtual `src` contains the visualization file name from the managed file path, but never exposes the absolute path:

```html
<cursor-content kind="visualization" src="visualizations/<slug>.html"></cursor-content>
```

Emit the exact tag shown only after the write completes, with no other attributes. Updates emit their new tag in the same turn.

**Completion gate.** If you wrote or updated an HTML visualization in this turn, do not finish until the final response contains exactly one content-reference tag for that file. Verify that the tag's `src` uses the same file name as the successful write and that the tag is on its own line. A prose description, file path, or successful write without the matching tag is incomplete.

## Review and return
- Return Markdown and Mermaid as complete assistant text. Use GitHub-flavored Markdown and a fenced `mermaid` block.
- Do not create a visualization file for a Markdown or Mermaid result.
- Did you choose the smallest format, and does the result answer the main question first?
- Do values, labels, units, and order match the source?
For inline HTML, also check:
- Does any element compete with that answer without a user need?
- Is the first paint useful, and does the composition hold at 320–360px and about 736px?
- Are all selectors, classes, tokens, functions, and identifiers defined, with valid semantic HTML and accessible names?
- Does the final response contain exactly one content-reference tag matching the written file name on its own line?

Stop after you return Markdown or Mermaid, or after you write the `.html` file and emit its content-reference tag.
Do not start servers, open browsers, or follow unrelated skills.

---

## Reference: `references/art.md`

# Artwork and illustration
Read this file for a picture, artwork, illustration, decorative scene, or poster.
Do not read the chart, component, mockup, or diagram references for artwork.
This fork replaces the Design posture and Color sections in `foundations.md`.
## Route by intent
- Route on the user intent and verb, not only the subject.
- A request to draw, illustrate, or make a picture, poster, scene, or decorative SVG is artwork.
- A request to understand a mechanism is a diagram, not artwork.
- A chart, tool, or UI mockup is not artwork.
## Aesthetic
Use SVG. Keep the viewBox and safe-area rules below. Use a different aesthetic from diagrams:
- Fill the canvas. Art should feel rich, not sparse.
- Use bold colors. Mix semantic and category tokens such as `--muted-foreground`, `--blue`, `--green`, and `--orange` for variety.
- Custom `<style>` color blocks are allowed. Freestyle colors are allowed. Use `light-dark(<light>, <dark>)` when you use custom colors.
- Layer overlapping opaque shapes for depth.
- Use organic forms with `<path>` curves, `<ellipse>`, and `<circle>`.
- Make texture with repetition: parallel lines, dots, or hatching. Do not use raster images, blur, or SVG filters.
- Use geometric patterns with `<g transform="rotate(...)">` for radial symmetry.
## SVG setup
- Emit one root SVG with `width="100%"` and a `viewBox` that contains the finished drawing.
- Keep a unique root `id` on the SVG or a wrapping element.
- Do not set a fixed outer pixel width. Do not use `chart.draw` or `.vis-chart`.
- Set `role="img"` and give the drawing a `<title>` and `<desc>`.
- Keep every mark inside the viewBox. Do not use negative `x` or `y`.
- After layout, set viewBox height from the lowest mark plus a small buffer.
- Keep a safe inset of about 40 viewBox units from each edge.
- Replace a broken SVG. Do not append a second SVG.
- One SVG per fragment.
## Review
- Does the canvas feel filled rather than sparse?
- Do custom colors use `light-dark(<light>, <dark>)` when they are not host tokens?

---

## Reference: `references/catalog.md`

# Host catalog
This file is the closed lookup for host-provided names.
If a host token, class, icon, or behavior is absent, the host does not provide it.
Every host-provided class starts with `vis-`. Use these classes before custom CSS, and do not redefine them.
A root-scoped custom selector is valid only when the fragment defines it.
Scope custom SVG rules to `svg.vis-chart` or the custom diagram ID or class. Never target every descendant `svg` in a root that can contain Lucide icons.
## Tokens
Only these custom properties are public author tokens:
- Base: `--background`, `--foreground`
- Card: `--card`, `--card-foreground`
- Primary: `--primary`, `--primary-foreground`
- Muted: `--muted`, `--muted-foreground`, `--tertiary-foreground`
- Accent: `--accent`, `--accent-foreground`
- Semantic: `--success`, `--warning`, `--danger`
- Border: `--border`
- Palette: `--brown`, `--red`, `--orange`, `--yellow`, `--green`
- Palette: `--cyan`, `--blue`, `--purple`, `--magenta`
## Internal implementation tokens
All other custom properties are internal. Do not use them in fragment CSS.
## Styled elements
- `a`; `h1`–`h6`; `p`; `ul` and `ol` through three levels; inline `code`
- `small`, `b`, `strong`, `th`, `hr`, `svg`
## Classes
- Layout: `.vis-section-stack`, `.vis-grid`, `.vis-row`, `.vis-column`, `.vis-center`
- Surfaces: `.vis-card`, `.vis-card-footer`, `.vis-category-surface`, `.vis-stat-card`, `.vis-stat-label`, `.vis-stat-value`, `.vis-chart-figure`
- Text: `.vis-text-small`, `.vis-text-muted`, `.vis-text-tertiary`, `.vis-text-warning`, `.vis-text-destructive`, `.vis-chart-text`
- Alignment: `.vis-text-end`, `.vis-text-center`, `.vis-text-nowrap`, `.vis-sr-only`, `.vis-separator-vertical`
- Controls: `.vis-controls`, `.vis-btn`, `.vis-btn-primary`, `.vis-btn-ghost`, `.vis-btn-icon`, `.vis-btn-block`, `.vis-btn-tile`
- Forms: `.vis-form-label`, `.vis-form-value`, `.vis-form-control`, `.vis-form-select`, `.vis-form-range`, `.vis-form-item`, `.vis-switch`
- Tables: `.vis-table-responsive`, `.vis-table`, `.vis-table-sm`; put `.vis-interactive` on `<tbody>` only for actionable rows
- Table attributes: `align="right"`, `align="center"`
- Feedback: `.vis-badge`, `.vis-alert`, `.vis-progress`, `.vis-progress-bar`, `.vis-progress-segmented`, `.vis-spinner`, `.vis-status`
- Gauge: `.vis-gauge`, `.vis-gauge.vis-small` (48px), `.vis-gauge.vis-large` (96px)
- Disclosure: `.vis-collapsible`, `.vis-tabs`, `.vis-tabs.vis-secondary`, `.vis-toggle-group`
- Chart: `.vis-chart`, `.vis-chart-meta`, `.vis-chart-meta-copy`
- Chart marks: `.vis-axis`, `.vis-grid-x`, `.vis-grid-y`, `.vis-mark`, `.vis-mark.vis-line`, `.vis-data-series`, `.vis-segment-gap`, `.vis-track`, `.vis-selection-guide`, `.vis-reference-guide`, `.vis-hover-guide`, `.vis-label`
- Legend: `.vis-legend`, `.vis-legend-item`, `.vis-swatch`
- Tooltip: `.vis-tooltip`, `.vis-chart-tooltip`, `.vis-tooltip-context`, `.vis-tooltip-row`, `.vis-tooltip-label`, `.vis-tooltip-value`
- Code: `.vis-snippet`, `.vis-snippet-prompt`, `.vis-code-block`
Class structures, element restrictions, and behavior are in the selected recipe file.
`--value` is a `.vis-gauge` parameter from `0` through `100`, not a global color token.
## Tone compatibility
Tone classes are component modifiers. They are not container or layout classes.
- `.vis-accent`, `.vis-success`, `.vis-warn`, `.vis-danger`: compatible with `.vis-badge`, `.vis-alert`, `.vis-status`, `.vis-gauge`, and chart tones.
- `.vis-inverted`: compatible with `.vis-badge`.
- `.vis-fg`, `.vis-fg-60`, `.vis-fg-30`: compatible with chart `.vis-mark`, `.vis-label`, and `.vis-swatch`.
- `.vis-fill-20`: compatible with chart `.vis-mark` and `.vis-swatch`; use it for an area, range, uncertainty, or box fill.
- `.vis-brown`, `.vis-red`, `.vis-orange`, `.vis-yellow`, `.vis-green`: compatible with `.vis-category-surface`, chart `.vis-mark`, `.vis-label`, and `.vis-swatch`.
- `.vis-cyan`, `.vis-blue`, `.vis-purple`, `.vis-magenta`: compatible with `.vis-category-surface`, chart `.vis-mark`, `.vis-label`, and `.vis-swatch`.
- `.vis-tone-secondary`, `.vis-tone-tertiary`: compatible with chart `.vis-mark`, `.vis-label`, and `.vis-swatch` that also has a palette or semantic tone class. Use them for lighter or darker fills of one series, not to tell line series apart.
Use semantic tones only for the named meaning.
## Host data attributes
- `data-tooltip="text"`: adds a host tooltip to its element.
- `data-tooltip-label="text"` with `data-tooltip-value="text"`: formats the host tooltip as one label-value row.
- `data-lucide="name"`: hydrates an approved icon name inside `<i aria-hidden="true">`.
A tooltip does not supply an accessible name.
Use `aria-hidden="true"` on a decorative icon.
No other author data attribute invokes host behavior.
Approved icon names:
- `search`, `arrow-up-right`, `check`, `x`, `info`, `alert`, `chart`
- `refresh`, `settings`, `plus`, `minus`
- `chevron-down`, `chevron-up`, `chevron-left`, `chevron-right`
- `copy`, `download`, `upload`, `link`, `mail`
- `user`, `users`, `calendar`, `clock`
- `star`, `heart`, `home`
- `file`, `folder`, `image`
- `play`, `pause`, `trash`, `pencil`, `lock`
The host creates tooltips and hydrates icons.
Do not add tooltip libraries or icon packages.

---

## Reference: `references/charts.md`

# Chart reference
Read for every chart, plot, part-to-whole view, or parallel timeline.
Do not hand-author static SVG chart marks.
## Host D3 runtime
`window.chart` is always injected ahead of fragment scripts. D3 is host-provided and is enabled only by this exact empty marker, included once in the fragment:

```html
<script data-runtime="d3"></script>
```

Without the marker `d3` is `undefined` and `chart.frame` and `chart.band` throw. Never write a script `src` or a CDN URL. The runtime provides every module of the d3 umbrella except d3-fetch. The network loaders (`d3.csv`, `d3.json`) do not exist, and no geodata ships with the runtime; embed all data.
## Supported API
- `chart.draw(node, paint)`: observes size and calls `paint({ width, height })`.
- `chart.frame(node, options)`: sets ranges, axes, and grids. Accepts scales, margins, `xTicks`/`yTicks` counts, `xTickValues`/`yTickValues`, formats, `xLabel`/`yLabel`, `xAxis: false`/`yAxis: false`, `xGrid`/`yGrid`. Returns `null` before useful size. Scales include margins.
- `chart.band(domain, range?)`: D3 band scale with `chart.BAND_PADDING`.
- `chart.labelMargin(labels) → number`: safe category-label margin.
- `chart.DEFAULT_MARGIN`, `chart.GRID_PAD`, `chart.BAND_PADDING`, `chart.BAR_MAX` (32), `chart.BAR_GAP` (4).
`x0`/`y0` are left and top bounds; `x1`/`y1` are right and bottom bounds. A numeric baseline is `frame.y(value)`.
## Cartesian structure
One `.vis-column` holds `figure.vis-chart-figure`, the D3 marker, and one behavior script. Inside the figure, put one `.vis-chart-meta` (with `.vis-chart-meta-copy`: `h3` title, then one short muted metric label) immediately before `svg.vis-chart[role="img"]`.
The host supplies responsive height, margins, grids on the quantitative axis, stroke widths, and type sizes. In `chart.draw`: clear, create scales, frame, then draw.
## Choose the chart
- One current value: `.vis-card.vis-stat-card`, never a one-bar chart. One ratio against a limit: `.vis-gauge` or a linear meter, not a two-slice pie.
- Compare magnitude: bars; ranked categories: horizontal bars, descending. Two-dimensional grid: heatmap.
- Time series: line; area only when filled magnitude matters. Distribution: histogram, box plot, or strip plot. Correlation: scatter.
- Range or interval: range bar, dumbbell, or band. Above and below a baseline: diverging bars.
- Part-to-whole: stacked bars before a donut. Allocation over time: one stacked chart per period on a shared scale. Parallel work: aligned lanes on one time axis.
- More than seven important classes: a table or small multiples, not more hues.
## Color
- Use one accent, usually `.vis-orange`, for one series. For `n` series, take the first `n` of `.vis-orange`, `.vis-blue`, `.vis-purple`, `.vis-green`, `.vis-yellow`, `.vis-brown` in order.
- Do not use `.vis-fg` as a fill on stacked or part-to-whole marks.
- Current versus baseline: `.vis-fg` and one accent. Gain/loss: `.vis-success` and `.vis-danger`, `.vis-fg` totals.
- `.vis-tone-secondary` and `.vis-tone-tertiary` only lighten or darken the same series.
- Axes, grids, values, and labels stay neutral. Never use `--primary`, `--accent`, `color-mix()`, or hardcoded colors on marks. Do not recolor a category on filter, sort, or selection.
## Marks
- `.vis-chart` only on the SVG; `.vis-mark` on filled marks; `.vis-line.vis-data-series` on data lines; `.vis-fill-20` on area, range, uncertainty, and box fills; `.vis-track` for muted geometry; `.vis-label` for in-plot text; `.vis-reference-guide` or `.vis-hover-guide` for dashed guides. Use `r=4` for fixed-radius circles, including line-chart points and hover markers. Do not apply it to radius-encoded marks.
- Tone classes (`.vis-orange`, `.vis-fg`, `.vis-tone-secondary`, and the rest) and `.vis-fill-20` are modifiers. They set no color on their own; a shape must also carry `.vis-mark`, `.vis-line`, or `.vis-label` to receive it. A shape with only a tone class keeps the SVG default black fill.
- Bars: at most `chart.BAR_MAX` (32px) thick, centered in the band. `n` grouped bars share one `BAR_MAX` cluster: each bar is `(BAR_MAX - BAR_GAP × (n - 1)) / n` wide with one `BAR_GAP` between bars. Stacked segments use `.vis-segment-gap`.
- Horizontal bars: `chart.labelMargin(labels)` and height `(row count × 40) + 80`.
- Histogram: bins from samples, each bar spans its full numeric bin; y from `frame.y(count)` to `frame.y(0)`.
- Area and radar: one `path.vis-mark.vis-fill-20` in the series tone plus a matching `.vis-line.vis-data-series` boundary in the same tone. An uncertainty or forecast band takes the tone of the series it belongs to; do not introduce a second hue for the band. Stacked area and streamgraph: opaque `.vis-mark.vis-segment-gap` fills, no strokes.
- Dumbbell: `line.vis-mark.vis-data-series` with solid endpoint fills. Box plot: box `.vis-mark.vis-fg.vis-fill-20`; median, whiskers, and caps `.vis-mark.vis-line.vis-data-series`.
- Donut: `pie().padAngle(0.02).sort(null)`, inner radius near 55–60%; center holds `text.vis-stat-value` and one `.vis-label`.
- Treemap: `d3.treemap().paddingInner(2)`, opaque group hues, light cell labels. Heatmap: two band scales and one foreground (`.vis-fg`) opacity scale; use orange only for one deliberate emphasis, never as the sequential scale; give in-cell labels an explicit `fill` of `var(--background)` over strong cells and `var(--foreground)` over faint cells.
- Parallel timeline: one time scale for axis, grid, lanes, and bars.
## Domains, ticks, and labels
- Derive numeric domains from all observations, uncertainty, and references; include zero only when the comparison needs it. Pad scatter domains so the largest mark fits.
- Axis titles via `xLabel`/`yLabel` as readable words with units, such as `duration (s)`. Compact ticks at or above 1,000 (`2.5k`). One `Intl.NumberFormat` per quantity.
- Keep every label inside the SVG with at least 4px between labels. Fix collisions by anchoring inward, moving along the free axis, or reducing ticks; never remove requested labels or drop below 11px. Never use a dual axis.
- Directly label up to four series; otherwise one `.vis-legend` of `<span class="vis-legend-item"><span class="vis-swatch vis-orange"></span>Read</span>` below `.vis-chart-meta-copy`. No legend for one series; never both a legend and direct labels.
## Interaction
- `data-tooltip="…"` (optionally `data-tooltip-label` and `data-tooltip-value`) on a real mark or a transparent hit target at least 32px across.
- Multi-series line or area uses one cross-series hover, built in this order:
  1. Append one full-plot transparent `rect[data-chart-hover-overlay="cross-series"]` last, so it sits above every mark.
  2. On pointer move, clamp the cursor x to the plot, invert it through the x scale, and interpolate every visible series between its two surrounding observations. Do not snap to the nearest sample.
  3. Draw one `line.vis-hover-guide[data-chart-hover-guide]` from `frame.y0` to `frame.y1` at the clamped x, and one `circle[data-chart-hover-marker]` (`r=4`) per visible series at its interpolated y.
  4. Show one `.vis-tooltip.vis-chart-tooltip` near the cursor: `.vis-tooltip-context` holds the x value, then one `.vis-tooltip-row` (`.vis-tooltip-label`, `.vis-tooltip-value`) per series in legend order.
  5. On pointer leave, hide the guide, markers, and tooltip. Legend toggles (`button.vis-legend-item[aria-pressed]`) hide a series' line, marker, and tooltip row together.
- Static legends use `span.vis-legend-item`; selection uses `button.vis-legend-item[aria-pressed]`.

---

## Reference: `references/components.md`

# Component recipes
Read this file for every form, tool, comparison, card, table, structured view, simulation, explainer, or dense categorical grid.
Start with semantic content. Add the smallest composition that completes the user job.
Do not invent dashboards, filler metrics, search, filters, reset actions, controls, values, options, labels, or states.
## Composition
- Choose one composition recipe before writing HTML:
  - Chart or simulation: put chart controls before one dominant chart; put simulation controls after one fixed-height stage.
  - Interactive explainer: requested controls and one dominant visual; add selected detail only when requested.
  - Bounded object: one `.vis-card` around the complete receipt, profile, record, or object.
  - Comparison: two through four equal peers with identical internal structure; use a table when precise row comparison matters.
- When no recipe fits, use unframed editorial flow for explanation or one `.vis-card` for a bounded object.
- Use `.vis-card` for a discrete bounded block, such as a metric, callout, summary, detail panel, or related control group.
- Keep ordinary cards neutral. Use `.vis-category-surface` only when its hue encodes category identity or a physical property.
- Use `class="vis-card vis-stat-card"` only with direct `.vis-stat-label` and `.vis-stat-value` children, in that order.
- Never add a third stat-card line, note, caption, icon, badge, or sparkline.
- Before adding custom fill, border, radius, or shadow to a container, use `.vis-card` or leave it transparent.
- Keep charts, diagrams, tables, controls, and the whole visualization unframed.
- Do not nest cards.
- For requested or source-backed summary metrics, use two through four equal-width peer cards when they improve scanning.
- Structure groups with spacing, layout, dividers, or visual marks instead of repeated containers.
- Render dense repeated items as rows with dividers. Do not wrap every item in a separate card.
## Simulations and explainers
- Use compact controls and one dominant visual. Add selected-state detail only when requested.
- Put live values in control labels or on the visual before adding summary cards.
- Treat maxima as limits, not targets.
- Add only requested step controls. Update one current visual instead of showing every step side by side.
- Do not add formulas, parameter panels, metric cards, or secondary views unless the user needs them.
- Put “Estimated” in metric labels or the accessible description. Do not add a visible method caption.
- Keep an animated mechanism inside one fixed-size stage. Animate transforms, not document flow.
## Dense categorical grids
- When selection reveals useful detail, place one compact horizontal selected-item summary before the grid and one small legend after it.
- Otherwise omit the selected-item summary.
- Show exactly one readable identifier per cell.
- Expose each cell's non-identifier details through its accessible name or the selected-item summary. Do not place badges or fact grids in cells.
- Allow selection only unless the user requests more interaction.
- Use a stable order and preserve readable labels at narrow widths.
## Tables
Use a table for values that users must scan or compare precisely.
Reduce optional columns before you add horizontal scrolling.
Wrap a table in `.vis-table-responsive` only when required columns still cannot fit, and put `.vis-table` on the `<table>`.
Use explicit column widths when the source has a clear column hierarchy.
Row dividers are always present. Add `.vis-interactive` to `<tbody>` only when row selection performs an action.
Use `.vis-text-end` for numeric cells.
Use `.vis-badge` for a short result or status cell. Do not stack a loose icon and text.
A direct `.vis-table` or `.vis-table-responsive` child removes card padding.
- Use sentence case for headers and tabular figures for end-aligned numbers.
- Use dense rows only when the source needs them. Do not reduce text size to fit more rows.
- Add `.vis-table-sm` only when source-backed rows need compact padding. It does not reduce the text size.
## Buttons and controls
Use `.vis-controls` only when the job needs a responsive group of controls.
Group controls by the visual they change. Use one control for one state.
Derive selection from native `checked`, `selected`, or `:has`; keep hover, focus, selection, and recommendation distinct.
Use `aria-pressed` for a toggle button. The host supplies its selected style. A selected `.vis-btn-tile` keeps its surface and gains a ring.
Do not disable an action for a correctable input error. Keep it enabled and validate inline after use.
Use native `disabled` only when the action is genuinely unavailable; show its reason as visible nearby text, not only a tooltip.
Wrap every text, select, or range control directly in one `.vis-form-label`; do not separate them with `.vis-column` or `.vis-row`.
Use `.vis-form-select` on `<select>` and `.vis-form-range` on `input[type="range"]`.
Outside mockups, use `.vis-form-value` for values beside controls and `.vis-stat-value` for stat-card values; both render monospace.
For a range value, use direct children `<span>Label</span>`, `<output class="vis-form-value">Value</output>`, then the `.vis-form-range`; this makes two rows.
Use `textarea.vis-form-control` for multi-line input.
For checkbox and radio rows, `.vis-form-item` directly contains the input followed by its matching label.
For an immediate setting, add `.vis-switch` to the checkbox in that structure.
- Set a range input `step` that matches the displayed precision.
- Start with `.vis-btn`. Use at most one `.vis-btn-primary` in the complete view; use `.vis-btn` or `.vis-btn-ghost` for other actions.
- Add `.vis-btn-block` for full width, `.vis-btn-tile` for a wrapping choice, or `.vis-btn-icon` only for an icon-only button.
- Use host component classes unchanged. Do not restyle their descendants, pseudo-elements, geometry, colors, or states.
- Use a `<button type="button">` for an action.
- Do not use `<a>` links or navigation. Keep every interaction inside the visualization.
Give optional inline messages `hidden` until text exists, then toggle content and `hidden` together.
## Feedback
Use `.vis-badge` for a short label and `.vis-alert` for a static callout.
Use a tone class only on its documented compatible component.
A `.vis-status` dot supplements visible text and stays `aria-hidden="true"`.
For determinate progress, use `.vis-progress[role="progressbar"]` with a direct `.vis-progress-bar`.
Set `aria-label`, `aria-valuemin`, `aria-valuemax`, and `aria-valuenow`; match the bar width to the value.
Use `.vis-progress-segmented` on the parent for source-defined segments.
Keep each segment width consistent with its represented value.
A `.vis-spinner` means active work; hide it from assistive technology and add visible text to its `role="status"` region.
For one 0–100 value, use `.vis-gauge[role="progressbar"]` with the four progress ARIA attributes.
Keep `--value`, visible text, and `aria-valuenow` equal.
Use `.vis-gauge.vis-small` or `.vis-gauge.vis-large` only when the surrounding density requires it.
## Selection and disclosure
Use tabs only when each view answers a related question.
Do not hide requested peer metrics or series behind tabs or toggles when they can fit together.
Keep every `input`, `label`, and `.vis-card` as direct children in this exact order:
```html
<div class="vis-tabs">
  <input id="summary" name="view" type="radio" checked /><label for="summary">Summary</label><div class="vis-card">Summary content</div>
  <input id="details" name="view" type="radio" /><label for="details">Details</label><div class="vis-card">Detail content</div>
</div>
```
For button-style tabs, add `.vis-secondary` to `.vis-tabs` and `.vis-btn` to every direct label.
For one small fixed choice, put `.vis-toggle-group[role="radiogroup"]` inside one `.vis-form-label`; directly alternate radio inputs and labels.
Use `<details class="vis-collapsible">` with a direct `<summary>` for optional detail.
Use `open` only when the first paint needs the disclosed content.
## Code and icons
For one command or path, `.vis-snippet` contains an optional hidden `.vis-snippet-prompt` and `<code>`.
For multi-line source, `figure.vis-code-block` contains an optional `<figcaption>` and required `<pre><code>`.
Use `.vis-text-destructive` only for errors or validation the user must notice.
Give every icon button an `aria-label`; set `aria-hidden="true"` on every decorative icon.
Use only approved `data-lucide` icons. Keep inline icons at 16–20px and decorative icons at 24px or less.
Do not hand-draw an SVG path to replace an approved host icon.

---

## Reference: `references/diagrams.md`

# HTML diagram reference
Read this file for HTML flowcharts, structural diagrams, technical schematics, data layouts, and illustrative mechanisms.
Use Mermaid for static labeled relationships, ERDs, database schemas, and class diagrams.
## Route by intent
- Route on the user intent and verb, not only the subject. A reference request needs a map: a flowchart for sequence, a structural diagram for containment. An intuition request needs a mental model: an illustrative mechanism.
- Default “How does X work?” to illustrative unless the user asks for architecture, steps, flow, or another reference form. Do not retreat to labeled process boxes when the user asks to understand a mechanism.
- A request for a picture, artwork, poster, or decorative scene is artwork. Read `references/art.md` instead.
- Use one diagram family per view.
## Plan before drawing
1. State the diagram’s one main point.
2. Select a family that exposes that point.
3. Choose the visual variable for each meaning: position, connection, containment, shape, or color.
Prefer one clear overview plus a focused detail over one dense mega-visual. Use no more than two panels side by side; stack further detail vertically.
## Header lockup and legend
Diagrams use the same header lockup as charts, so both read as one system.
- Start every figure, and every side-by-side panel, with one header lockup placed immediately before its drawing, inside the same `.vis-column`:

> Continued in [`references/part-2.md`](references/part-2.md).
