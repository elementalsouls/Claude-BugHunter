# visualize (continued - part 2)

```html
<div class="vis-chart-meta">
  <div class="vis-chart-meta-copy">
    <h3>Distant object</h3>
    <span>Lens thin, rays nearly parallel</span>
  </div>
  <div class="vis-legend">
    <span class="vis-legend-item"><span class="vis-swatch vis-blue"></span>Light</span>
  </div>
</div>
```

- The `h3` is the title. The `span` is one optional subtitle of at most six words with no period. The host sizes both; do not add margins, font sizes, or a bare `h3`/`p` pair anywhere in the fragment.
- When color carries meaning, put one `.vis-legend` inside `.vis-chart-meta` after `.vis-chart-meta-copy`, as charts do. Use `span.vis-legend-item` with `.vis-swatch` and a palette modifier. No legend for a single hue; no legend below the drawing.
- Do not give the diagram SVG the `.vis-chart` class or wrap it in `figure.vis-chart-figure`; those set chart heights and margins.
## No prose inside the diagram
Explanation belongs in the chat response, not in the fragment.
- Do not put sentences, paragraphs, bullet lists, numbered step lists, notes, takeaways, or caveats inside the visualization. Do not end a figure with a summary line.
- Inside the diagram use only: the header lockup, direct labels, values with units, callouts of at most six words, and the legend.
- Number steps with small numerals placed on the drawing, not with a list beside it.
- In SVG, give each `<text>` the `.vis-chart-text` class. SVG text does not wrap; use explicit rows and short labels.
- Keep at least 8px between text and unrelated marks. Never let a stroke cross text.
## Sizing
The chat column is about 736px wide and shrinks to 320px. The host scales an SVG to its container, so a fixed `viewBox` scales text with it.
- Lay out a full-width figure from the measured container width and re-run on resize. A static 736 `viewBox` halves label size in a narrow column.
- Match a static `viewBox` to its rendered width: about 350 for one of two grid panels, 736 for a full-width figure. Never set a pixel height; keep every mark inside the viewBox.
## Geometry
- Size a node to its text plus 24px padding: about `max(title characters × 8, subtitle characters × 7) + 24` wide, 56px tall for two lines.
- Count named components first. Place at most four full-size nodes in one horizontal tier; for six or more components, group or split the explanation.
- Calculate each tier width before assigning coordinates. Wrap, stack, or split before nodes overlap. Keep at least 20px between unconnected peers and about 48px between connected flow nodes.
## Surfaces and strokes
The drawing must read clearly at a glance. Faint outlines look hesitant and are hard to read.
- Use `.vis-card` for HTML nodes and detail regions. Add `.vis-category-surface` plus one palette modifier only when color carries meaning.
- Stroke tokens by role: `var(--foreground)` for the subject's silhouette and primary structure; `var(--muted-foreground)` for secondary structure and internal detail; `var(--border)` only for guides, dimension lines, leaders, and frames. Never draw the subject's outline in `var(--border)`.
- Draw a solid object as a closed shape with a fill and a `var(--foreground)` outline: `var(--muted)` or `var(--card)` when neutral, a light tint when color has meaning. Reserve `fill="none"` for wires, paths, rays, connectors, and guides.
- Use 1px strokes by default; the main silhouette may use 1.5px. Add `vector-effect="non-scaling-stroke"` so responsive scaling does not thicken lines.
## Connector routing
- Test each connector route against every node and label. Use a direct route only when it crosses no node interior; otherwise use one orthogonal detour.
- Stop connectors at node edges with `fill="none"`. Do not draw through a node and hide the line with fill.
- Use a short labeled return cue when a physical feedback path would traverse the whole layout.
## Color as meaning
- Color must explain category, state, direction, quantity, or the current subject. Use at most two non-neutral hue families unless the data requires distinct categories and a legend.
- For a colored HTML node, combine `.vis-card`, `.vis-category-surface`, and one palette modifier. For a colored SVG node, put `.vis-category-surface` and one palette modifier on a `<g>` with direct shape and text children.
- Use `.vis-success` and `.vis-danger` only for true success/failure or kept/dropped states. Use warm or cool hues for physical properties only when the mapping is truthful.
## Family cues
- Flow: one direction, four or five focused stages, edge labels for branches, a clear return cue for feedback.
- Structure: containment only when location matters, at most three levels, external inputs and outputs outside.
- Data layout: size fields proportionally, label units, expose one concrete example value.
- Technical schematic: stroke-first construction, reference guides, dimensions, fill only for material, region, or state.
- Illustrative mechanism: draw the mechanism itself with a cross-section, cutaway, or spatial metaphor, not generic boxes.
- Before-and-after: a shared frame and object identity; show only the change.
## Interaction
- Keep the diagram’s main meaning available without interaction. Do not make every node clickable or call undefined host functions.
- If selection adds value, use one accessible in-page control and update one nearby detail region. For an explicitly interactive explainer, expose at most one real system control. Static explanations get no controls.
## Review
- Check label fit, text size, and connector intersections at 736px and 360px.
- Check that the subject's outline reads clearly against the background.

---

## Reference: `references/foundations.md`

# HTML foundations
Read this file for every HTML visualization. It implements the constitution in `SKILL.md`.
## Composition mechanics
- Keep the root transparent and unframed unless the UI mockup carveout applies.
- Do not add item counts, source metadata, or branch and build captions unless they affect a user decision.
## Design posture
- Make the visualization feel native to the host instead of embedded from another product.
- Artwork follows `references/art.md` for posture and color instead of this section.
- Never put a colored one-sided border on a rounded surface. Use spacing, a divider, or one complete neutral border.
- A sequential color scale or physical-property gradient is valid only when it encodes data or mechanism.
- Friendly character belongs in concise copy and useful interaction, not extra chrome.
## Layout
- Use one root `.vis-section-stack` for the major regions unless the UI mockup carveout applies.
- Use `.vis-column` for ordered elements inside one region.
- Use `.vis-row` for compact related values or actions that can wrap.
- Use `.vis-grid` only for equal-width peer comparisons; do not put controls in it.
- Use `.vis-controls` only for responsive labeled fields; put each `.vis-form-label` directly inside it.
- Use 24px between major regions, 12px inside a region, and 8px for compact label-value groups.
- Give each region one job: controls, peer metrics, primary visual, or selected detail.
- Keep one control and its label, value, input, and validation message in the same region.
- Give peer components equal columns, outer geometry, padding, and internal order.
- Reject fixed-width roots, horizontal page spill, nested scroll regions, CSS `position: fixed`, and viewport-sized shells.
- The host supplies the edge inset and lets charts span the full width. Do not add duplicate root padding, chart insets, or negative outer margins.
- Use `minmax(0, 1fr)` for a grid track that must stay inside its container.
- Use `.vis-table-responsive` only when table columns cannot fit after reasonable wrapping.
- Size every chart SVG from its actual container through the host chart API in `references/charts.md`. Size a diagram SVG from its measured container per `references/diagrams.md`. Artwork uses the SVG setup in `references/art.md`.
- At narrow widths, reduce ticks and optional annotations. Keep visible text at least 11 screen pixels.
## Accessibility
- Start a complex interactive HTML view with one `.vis-sr-only` sentence that summarizes its purpose.
- Keep native tab order. Do not add positive `tabindex` values or suppress focus styles.
- Keep important information visible without hover.
- Make pointer targets large enough to use. Add transparent hit targets when a small mark needs interaction.
## Typography
- Use normal text by default and `.vis-text-small` only for secondary annotations.
- Add one concise heading only when the visualization needs it for interpretation.
- Do not add a redundant heading to a chart, table, tool, mockup, or structured view whose purpose is clear.
- Do not apply text size, weight, color, or utility classes to `h1`–`h6`.
- Do not set custom font sizes or line heights outside a UI mockup. The host sizes chart titles, labels, and legends.
- Do not use all caps for decoration or bold words inside a sentence.
- Do not use emoji as icons or decoration. Use an approved host icon when one exists.
- Use `.vis-text-muted` for necessary supporting copy and `.vis-text-tertiary` for placeholders and timestamps.
- Put caveats in an accessible description or metric label, not a visible caption.
- Do not apply opacity to normal text for hierarchy. Use the documented text class.
- Keep the host type defaults. Reserve monospace type for code identifiers.
## Color
- Assign color in this order: neutral structure, semantic state, stable category, then physical property.
- Keep generic steps, boundaries, containers, connectors, axes, grids, and inactive content neutral.
- Use semantic tones only for their named meanings.
- Keep one category hue stable across marks, labels, legends, controls, selected details, and related views.
- Do not assign color by sequence, rank, or visual variety unless an ordered scale encodes a numeric value.
- Outside charts, avoid red, yellow, and green for arbitrary categories. Chart series use stable identities and ramp roles from `references/charts.md`.
- For a physical mechanism, warm hues can encode heat or energy, cool hues can encode cold, and green can encode organic material.
- Keep large-area fills subtle. Keep structural grids and inactive marks thin and neutral.
- Keep values, axes, and direct labels neutral. Apply series color to marks and matching legend swatches.
- Check text contrast against its actual surface, especially muted text on filled surfaces.
## Motion
- Keep the first paint static and complete.
- Move marks to their new values. Do not use fade-only transitions, looping motion, or decorative entrance animation.
- A requested moving first paint permits one finite settling animation. Never reverse it automatically or start a loop.
- Keep the outer stage at a fixed height. Animate transforms inside it.
- Never animate width, height, margin, padding, or other document-flow properties.
- Honor `prefers-reduced-motion`.
## Interface copy
- Write an error as one sentence that states what happened and the next action. Do not show raw exceptions or an `Error:` prefix.
- Use a direct completed-state label such as “Saved.” Do not add “successfully.”
- Use a realistic valid placeholder value. Do not prefix it with “e.g.” or repeat the visible label.
- Explain what can appear in an empty area and name the next useful action. Do not use “Nothing here yet.”
- In system UI, use “your” for user-owned objects and never speak as “I.” Use direct past-tense confirmations.
- Do not add links or navigation. Keep every interaction inside the visualization.
- Start button labels with a verb. Use one through three words and no terminal punctuation.
## Interaction and scripts
- Format every computed number before display with `Math.round`, `toFixed`, or `Intl.NumberFormat`.
- Apply this rule to control readouts, totals, labels, axes, tooltips, and derived values.
- Validate required input in the action handler. On invalid input, stop and show a clear inline error beside the control.
- Clear a validation error when the user edits the related input.
- Do not use fullscreen APIs or controls. For expansion, toggle an in-flow layout and update the control label synchronously.
- Never load an external script, style, or module. Host runtimes are injected, not loaded; the exact D3 marker in `references/charts.md` is the only opt-in hook.
- Place the inline behavior script after every HTML element that it queries or changes.
- Mutate existing interactive elements. Do not replace them with `innerHTML` after listeners are attached.
- Omit HTML and CSS comments from generated fragments.

---

## Reference: `references/mockups.md`

# UI mockups and prototypes
Read this file when the user explicitly asks to preview or explore a prototype, mockup, UI design, component, screen, or application surface.
This is the carveout module: rules here relax the host-token, typography, and invented-data rules in `SKILL.md` and `references/foundations.md`.
The interface copy rules in `references/foundations.md` still apply.
## Product identity
- Match the product context in the request, including its chrome, navigation, typography, colors, and content.
- If the product design is unavailable, infer a coherent design from the platform and request.
- For Cursor or another host-product mockup, use host classes and tokens unchanged.
- For an external product, create an original root-scoped visual language. Use embedded or system fonts; never load an external font.
## Surfaces and theming
- Leave the chat-adjacent area transparent. Apply an opaque fill to every depicted product surface, including dialogs and floating menus.
- Place temporary layers above the primary product content.
- Support both themes with product-specific `light-dark(<light>, <dark>)` colors unless the user requests one theme.
- Keep ordinary and action text contrast at least 4.5:1, and large text at least 3:1.
- At component scale, show one feature or mobile view inside a bounded product context.
- At application scale, use the available width for the shell or page. Do not add a separate outer card.
## Structure and content
- Put application-wide controls in the application chrome and local controls in their component.
- Choose one compact or comfortable density and apply its control height, padding, and spacing consistently.
- Do not stack a popover on another popover. Use one dialog or an in-flow detail region for the next decision layer.
- When source content is absent, use realistic illustrative copy, content, and states. Do not present them as observed facts.
- Never add a badge or label that names the artifact as a mockup, prototype, UI, diagram, or demo.
- Omit filler dashboards, filler cards, oversized icons, and controls with only one possible option.
- Use semantic controls, realistic spacing, and deliberate product-specific details. Do not fake a screenshot when inspectable UI is needed.
