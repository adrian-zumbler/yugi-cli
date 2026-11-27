---
name: yugi-cli
description: Black-and-white developer-tool landing where the product's own terminal output is the only picture.
colors:
  ground-black: "#000000"
  terminal-surface: "#0A0A0A"
  hairline-grey: "#333333"
  text-white: "#EDEDED"
  text-muted: "#A1A1A1"
  text-dim: "#8A8A8A"
typography:
  display:
    fontFamily: "Schibsted Grotesk, -apple-system, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "clamp(36px, 5.2vw, 56px)"
    fontWeight: 600
    lineHeight: 1.08
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "Schibsted Grotesk, -apple-system, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "32px"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Schibsted Grotesk, -apple-system, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.6
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Schibsted Grotesk, -apple-system, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.6
  lede:
    fontFamily: "Schibsted Grotesk, -apple-system, Segoe UI, Helvetica, Arial, sans-serif"
    fontSize: "18px"
    fontWeight: 400
    lineHeight: 1.55
  command-title:
    fontFamily: "Spline Sans Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "20px"
    fontWeight: 500
    lineHeight: 1.6
    letterSpacing: "-0.01em"
  terminal:
    fontFamily: "Spline Sans Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "13.5px"
    fontWeight: 400
    lineHeight: 1.7
    fontFeature: "tabular-nums"
  label:
    fontFamily: "Spline Sans Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.6
rounded:
  sm: "4px"
  md: "6px"
spacing:
  gutter: "24px"
  block: "40px"
  section-head: "48px"
  section: "88px"
  hero-gap: "28px"
components:
  button-primary:
    backgroundColor: "{colors.text-white}"
    textColor: "{colors.ground-black}"
    rounded: "{rounded.md}"
    height: "44px"
    padding: "0 20px"
  button-primary-hover:
    backgroundColor: "{colors.ground-black}"
    textColor: "{colors.text-white}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.text-white}"
    rounded: "{rounded.md}"
    height: "44px"
    padding: "0 20px"
  terminal-frame:
    backgroundColor: "{colors.terminal-surface}"
    textColor: "{colors.text-muted}"
    rounded: "{rounded.md}"
    padding: "18px 20px"
  copy-control:
    backgroundColor: "transparent"
    textColor: "{colors.text-dim}"
    rounded: "{rounded.sm}"
    typography: "{typography.label}"
    padding: "4px 8px"
  top-bar:
    textColor: "{colors.text-muted}"
    height: "64px"
---

# Design System: yugi-cli

## Overview

**Creative North Star: "The Plain Terminal"**

The developer-tool landing played straight: pure black ground, white type, one cool grey scale, no accent hue. The product's own terminal output is the only picture; there is no illustration, no raster, no icon. Credibility comes from real command output set in mono, not from decoration. The user chose the category standard with Vercel as the craft bar, and the build holds to it.

Density is calm and editorial: a 1080px column, 88px section rhythm, hairlines instead of boxes. Hierarchy is carried by size, weight (600 for headings, 400 for reading) and a three-step grey ladder. Motion is nearly absent: 150ms ease-out color changes on hover, a blinking caret in the hero terminal, a two-second "Copied" confirmation.

**Key Characteristics:**
- Monochrome: black, near-black, hairline grey, three text greys. No hue anywhere.
- Two faces: Schibsted Grotesk for every word, Spline Sans Mono for commands and output.
- 1px #333 hairlines divide sections, columns, rows; they replace cards.
- 6px radius only on buttons and terminal frames; 4px on the small copy control.
- Real output as proof; the hero terminal is the memorable moment.

## Colors

A black-and-white palette with a grey ladder; the only emphasis is white itself.

### Primary
- **Text White** (#EDEDED): headings, command lines, the primary button fill, focus rings, text selection fill. White is the one accent; its contrast against the black ground is the emphasis.

### Neutral
- **Ground Black** (#000000): page background, primary-button label and hover fill, and the 80% translucent top bar.
- **Terminal Surface** (#0A0A0A): the terminal frame fill, a barely lifted step above the ground.
- **Hairline Grey** (#333333): every 1px border, section rule, table row, scrollbar thumb, ghost-button outline.
- **Text Muted** (#A1A1A1): ledes, descriptions, nav links, terminal output body.
- **Text Dim** (#8A8A8A): terminal bar labels, the `$` prompt, step numbers, footer, secondary command-title parameters, the Copy control at rest.

### Named Rules
**The No Hue Rule.** No accent color exists. Emphasis is white against grey, never a tint. A new accent requires a new world decision, not a local addition.

**The Grey Ladder Rule.** Text uses exactly three steps: white for what to read first, #A1A1A1 for explanation, #8A8A8A for metadata. Do not add a fourth grey for text; #8A8A8A is the floor for legible text on black.

## Typography

**Display / Body Font:** Schibsted Grotesk (with -apple-system, Segoe UI, Helvetica, Arial), weights 400, 500, 600.
**Label/Mono Font:** Spline Sans Mono (with ui-monospace, SFMono-Regular, Menlo, Consolas), weights 400, 500.

**Character:** a warm, slightly editorial grotesk for prose against a precise mono for everything the machine says. Headings run tight (negative tracking), prose runs open (1.55 to 1.6).

### Hierarchy
- **Display** (600, clamp(36px, 5.2vw, 56px), 1.08, -0.03em): the single hero headline, balanced wrap, max 34ch.
- **Headline** (600, 32px, 1.15, -0.025em; 26px under 600px): section titles.
- **Title** (600, 18px, -0.01em): purpose-column headings.
- **Body** (400, 16px, 1.6): command descriptions; secondary prose steps down to 15px and 14.5px in #A1A1A1. Lede is 18px / 1.55 in #A1A1A1, max 56ch.
- **Command title** (Mono 500, 20px, -0.01em): command names, with parameters in #8A8A8A.
- **Terminal** (Mono 400, 13.5px / 1.7, tabular numerals; 13px in command blocks, 12.5px under 600px): commands and output.
- **Label** (Mono 400, 12px): terminal-bar titles, the Copy control. Nav and footer are 14px and 13px grotesk.

### Named Rules
**The Two Voices Rule.** Prose is Schibsted Grotesk; anything the user could type or the tool prints is Spline Sans Mono. Inline `code` is mono at 0.92em.

## Layout

A single centered column, max 1080px, with 24px gutters (respecting safe-area insets). The hero is centered; every section after it is left-aligned under a section head (max 60ch, 48px below). Sections are separated by a 1px hairline and 88px of padding top and bottom (64px under 600px). Content blocks inside sections are spaced 40px, with 28px between hero elements.

Multi-column areas are divided by hairlines, not gutters or boxes: the purpose grid is two columns with a 1px center rule and row rule; each command is an info row (7fr / 5fr, 48px gap) above a full-width terminal; MCP tools are a two-column definition list with row rules; steps are a 40px number gutter plus content (max 840px). Terminal frames are 840px max in the hero and full column width elsewhere.

Responsive: at 860px the purpose grid and command info collapse to one column; at 600px section padding drops to 64px, h2 to 26px, the nav keeps only its last link, tool definitions stack, and the hero terminal wraps long lines instead of scrolling. Scroll offset is 72px under the sticky bar.

## Elevation & Depth

Flat. There are no drop shadows. Depth is conveyed by one tonal step (#0A0A0A terminal over #000 ground) and by 1px hairlines. The sticky top bar is the only layered element: 80% black with a saturate(180%) blur(8px) backdrop and a hairline below, because content scrolls under it.

### Named Rules
**The Flat Rule.** Surfaces are flat at rest and on hover. Hover changes color or border color, never lift or glow.

## Shapes

Restrained and rectilinear. Radius is 6px on buttons and terminal frames, 4px on the small Copy control, 2px on the focus ring. Everything else (section rules, columns, rows, the top bar) is square and defined by 1px hairlines. The terminal frame clips its content (overflow hidden) so its header bar and body share the corner.

### Named Rules
**The Two Radii Rule.** Controls and terminals use 6px; the nested small control uses 4px. Do not give text blocks, columns or sections a radius.

## Components

### Buttons
- **Shape:** 44px tall, 6px radius, 15px / 500 label, 0 20px padding, 1px border.
- **Primary:** white fill (#EDEDED), black label; on hover it inverts to black fill with white label and the border stays white.
- **Ghost:** transparent, white label, #333 border; hover turns the border white.
- **Transition:** color, background, border-color 150ms ease-out. Focus shows a 2px white outline, 3px offset.

### Terminal Frame
The signature component. A #0A0A0A frame with a 1px #333 border and 6px radius, headed by a 36px bar (mono 12px, #8A8A8A: a title on the left, Copy on the right) and a hairline. The body is mono over #A1A1A1 with command lines in white and a `$ ` prompt in #8A8A8A drawn before them. The hero's final line carries a 7px blinking caret (1.1s steps), disabled under reduced motion. Content is real tool output only.

### Copy Control
Text-only mono 12px button, #8A8A8A at rest; hover turns text white and reveals a #333 border. After a click it reads "Copied" in white for 2 seconds, then returns. Every command block carries one.

### Navigation
A 64px sticky bar: the mono wordmark (15px / 500) left, grotesk 14px links in #A1A1A1 right, white on hover (150ms). No active state; links are in-page anchors. Under 600px only the last link remains.

### Command Row
Mono 20px title with dim parameters, a "what" line in 16px white-ish body, a "how" note in 14.5px #A1A1A1 with inline code in white, and a terminal beneath. Rows are divided by hairlines.

### Definition List (MCP tools)
Mono 14px term, #A1A1A1 description, 12px vertical padding, hairline under each row; stacks under 600px.

## Do's and Don'ts

### Do:
- **Do** keep the palette to #000, #0A0A0A, #333 and the three text greys (#EDEDED, #A1A1A1, #8A8A8A).
- **Do** show real captured tool output in terminals and give every block a Copy control.
- **Do** divide content with 1px #333 hairlines instead of cards, boxes or tiles.
- **Do** use 150ms ease-out for hover and focus, and honor prefers-reduced-motion.
- **Do** keep primary actions white-on-black with an inverting hover, with a 44px target height.
- **Do** set commands, output, parameter names and tool names in Spline Sans Mono.

### Don't:
- **Don't** add an accent hue, gradient, glow, or drop shadow; depth is one tonal step and hairlines.
- **Don't** add icons, illustrations or decorative imagery; the product output is the picture.
- **Don't** wrap features in identical rounded cards or icon tiles.
- **Don't** mock a terminal with invented text; every line must come from the tool.
- **Don't** use Geist or a system display face; Schibsted Grotesk and Spline Sans Mono are the pair.
- **Don't** add entrance animations or any motion beyond hover, the caret and the Copied confirmation.
- **Don't** set text below #8A8A8A on black.
