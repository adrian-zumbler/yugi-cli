---
version: 1
slug: "docs-index-html"
primary_target: "docs/index.html"
related_targets: []
---

# Surface brief: docs/index.html (landing)

Scope: the project landing page, one static file served from `docs/`. Visitor mode: Persuade.

Audience: developers running an AI coding agent (Claude Code, Codex) who want a trustworthy local Yu-Gi-Oh! card catalog their agent can query. Job: decide in seconds whether to build it and register the MCP server. Action: build from source, then register the MCP server. Proof: real CLI output captured from the local catalog; the README's documented formats. Constraints: no npm package, no public repo URL, no logo, no testimonials or numbers beyond what the tool prints; features and purpose first; dark; minimal.

Chosen direction: the category standard (user's standing exit), craft bar Vercel. Memorable moment: the hero terminal answering a Spanish question with real ranked cards.

## Direction contract

THESIS: The developer-tool landing played straight, in black and white, where the product's own output is the only picture. It refuses the decorated version of the same page: glow, gradients, icon tiles, feature cards with identical radii, a mocked terminal with fake text.

OWN-WORLD: Pure black ground, white type, one cool grey scale (#EDEDED, #A1A1A1, #666, #333, #111) and no accent hue; the primary button is white on black and inverts on hover. Schibsted Grotesk for every word, Spline Sans Mono for commands and output (Geist was the first choice and was replaced: it is Vercel's own face and the detector flags it as overused). 1px #333 hairlines between sections, 6px radius only on buttons and the terminal frame, a 1080px max grid with 24px gutters.

STORY: The visitor reads the headline and knows it is a local Yu-Gi-Oh! catalog for terminals and agents; the terminal proves it works in their language; the command list shows what it can do; they build it and register the MCP server.

FIRST VIEWPORT: Top bar: `yugi-cli` left, Commands / MCP / Get started right, hairline below. Centered headline (two lines, 56px desktop), one-sentence lede, then two buttons side by side: "Build from source" (white) and "Register with Claude Code" (outlined). Below, a 840px-wide terminal frame with the real Spanish question and its three ranked answers in mono 13.5px, ending at the fold; the first section hairline marks the fold's edge.

FORM: the category standard (canon card), not on the seven-candidate list; chosen by the user over the roll's assigned candidate 6 (duel disk readout). seed:bfa1cc8fbf6aaddf

Signature interaction: every command block has a Copy control that reads "Copied" for two seconds after use; the hero terminal's caret blinks and nothing else moves. Motion grammar: 150ms ease-out on hover and focus only; no entrances; reduced motion disables the caret blink.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

Unresolved: public repository URL and npm publication (omitted from the page until they exist). The page documents `path` and the nine MCP tools shipped on the `feat/combo-path-search` branch, not yet merged to `main`.
