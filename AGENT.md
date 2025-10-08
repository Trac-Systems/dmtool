## Purpose

dmtool is a standalone CLI that turns a user’s local layered art into a self‑contained HTML renderer with block‑driven traits (Natcats‑style), plus rarity simulation and distribution checks against an ord‑tap index. It ships with no artwork and no IP.

Summary
- Default strategy mirrors Natcats’ block‑driven principle (not their exact rules or art) and references the Natcats element by default (content `3b.3b.11.element`). Observed supply is 8,064. You can change `elementId` at any time for your own collection.
- ord‑tap is optional; only needed for `analyze` and minted‑set `simulate` modes.
- The tool is agent‑friendly: adjust configs (traits, weights, compression), rebuild, and simulate/analyze in tight loops. Great fit for Codex‑style “vibe coding”.

## Key Principles

- No art in repo. Never add or commit user art. The tool only references local folders via `layersRoot`.
- Defaults mirror Natcats mechanics (derive traits from the mint block) without bundling any of their assets.
- Everything is dynamic: folder keys (traits) come from config; do not hard‑code “eyes/hands/etc.”.
- Keep the CLI friendly for both interactive and parametrized usage.

## Project Structure

- `bin/dmtool.js`: CLI entry. Commands: `init`, `build`, `simulate`, `analyze`.
- `src/interactive.js`: Interactive config generator. Writes `dmtool.config.json` in CWD.
- `src/build.js`: Packs folders into atlases and emits a single inline `renderer.html`.
- `src/simulate.js`: Computes rarity exposure across folders/groups by sampling blocks.
- `src/analyze.js`: Pulls a ticker’s mints from ord‑tap and reports gate frequencies.
- `src/strategies/natcats.js`: Default block‑gating helpers (gates + PRNG). Keep generic.
- `src/utils/*`: helpers (hash, IO).
- `README.md`: non‑expert friendly docs.
 
## Running the CLI

- Local (inside this repo):
  - `cd dmtool`
  - Run directly: `node bin/dmtool.js <command>` (e.g., `node bin/dmtool.js build`)
  - Or use npm scripts: `npm run build`, `npm run simulate`, `npm run analyze`, `npm run init`
- Global (optional):
  - `cd dmtool && npm link` — adds `dmtool` to your global npm bin
  - Then invoke as `dmtool <command>` anywhere on your system
  - Undo with: `npm unlink -g dmtool`
 - DMT templates: `src/dmt.js` writes deploy/mint JSON with `<...>` placeholders for manual replacement.

## Compression

- Toggle via `dmtool.config.json` → `compression.enabled` (default `false`).
  - When `false`, the builder prioritizes quality and does not auto‑degrade width/quality; it will warn if the output exceeds 350 KB.
  - When `true`, the builder applies your explicit compression profiles (or default heuristics) to try to meet the cap.
- No auto‑tune: the builder does not iterate over many combinations. It selects the first profile that yields size ≤ `compression.maxKB` (default 350 KB). If none qualify, it keeps the last attempt and warns.
- Heuristics (when not overridden):
  - Background‑like folders → AVIF (lower quality).
  - Outline/line folders → PNG‑8 (small palette).
  - Foregrounds → AVIF.
  - Atlases are basE91‑packed; runtime decodes to Blob URLs.

### Creating Profiles (Recommended)

Define `compression.profiles` as an ordered list. Start with your target width and moderate qualities, then provide one or two fallback profiles with smaller widths/qualities. Example:

```
"compression": {
  "enabled": true,
  "maxKB": 350,
  "profiles": [
    { "W": 400, "BG_Q": 28, "FG_Q": 68, "OUT_COL": 12, "BRAND_COL": 6 },
    { "W": 360, "BG_Q": 12, "FG_Q": 38, "OUT_COL": 12, "BRAND_COL": 6 }
  ],
  "overrides": {
    ".bg": { "kind": "avif", "q": 10 },
    ".outline": { "kind": "png8", "colors": 12 }
  },
  "brand": { "colors": 6 }
}
```

Notes:
- If your folder keys are generic (e.g., `f1..f8`), use `overrides` with exact keys (e.g., `"main.f1"`) to force encoders (backgrounds AVIF, outlines PNG‑8). Otherwise heuristics might not match and outputs can be larger than expected.
- You can override the cap per-run via `--maxKB 300`.

## Config (dmtool.config.json)

- `elementId`: Inscription id string (e.g., `<TXID>i0`). Do not use human aliases like `3b.3b.11.element`. This value is not used by the builder directly, but is kept for downstream DMT JSON authoring.
- `strategy`: default `natcats`.
- `layersRoot`: filesystem path to art.
- `category`: logical grouping (e.g., `main`).
- `folders`: array of `{ key, path }` in z‑order. Folder keys are joined as `<category>.<key>`.
- `render`: `{ width, brand: { path, width, opacity } }`.
- `weightsPath`: path to `weights.json`.
- `folderRules`: rarity gate rules by folder key (see below).

## Weights (weights.json)

- Map: `<category>.<key>` to `{ filename: { group, w } }`.
- Groups are free‑form but default UI assumes `common/uncommon/rare/mythic`.
- Files not listed default to `{ group: "common", w: 1 }`.

## Folder Rules (Rarity Gates)

- Map: `<category>.<key>` → `{ rare?: Rule, mythic?: Rule }` where `Rule` is:
  - Simple: a string gate name (`"pal4"`, `"square3"`, `"tz2"`, `"tz3"`, `"run4"`, `"rarePrime"`, `"mod97"`)
  - Or `{ any: [Rule, ...] }` / `{ all: [Rule, ...] }`
  - Or `{ mod1000_in: [111,222,...] }` for 3‑digit tail membership
- Example:
```
{
  "main.bg": { "mythic": { "any": ["run4", "tz3", { "mod1000_in": [111,222,333,444,555,666,777,888,999] }] }, "rare": { "any": ["pal4","square3","tz2","mod97","rarePrime"] } }
}
```

## Strategy Extensibility

- Add a new file in `src/strategies/` implementing:
  - Gate computation on a block (or any input you choose)
  - Allowed‑groups evaluation compatible with folderRules
  - Deterministic RNG (`rfloat(block,salt)`) for trait selection
- Update `dmtool.config.json` to set `strategy` to your module name.

## Build Flow

- Reads config → scans `layersRoot` per `folders` → builds AVIF/PNG atlases (loss settings are generic) → embeds `PACK.meta` and `PACK.rules` → writes `dmtool/out/renderer.html`.
- Inline JS: computes gates from `blk`, resolves enabled groups via `PACK.rules`, picks files by weight deterministically, and renders in folder order.

## Simulation & Analyze (ord‑tap optional)

- `simulate` (sampled): samples blocks in a range and reports per‑folder group exposure using your `weights.json`.
- `simulate` (minted‑set): `--ticker <name> [--host ...] [--unique true|false]` pulls the actual minted blocks from ord‑tap, reports per‑folder gate rates and weighted pick exposure using your weights. This mode requires ord‑tap; the basic sampled mode does not.
- `analyze`: connects to ord‑tap and reports gate frequencies across real mints (quick gate stats without trait weights). Optional.

## DMT Templates (Deploy/Mint)

- `dmt:deploy-template`: writes `out/dmt-deploy-template.json` with placeholders you must update (`<RENDERER_INSCRIPTION_ID>`, `<TICKER>`, and optionally `<ELEMENT_INSCRIPTION_ID>` if your config uses a placeholder). If `privilegeAuthId` (or `prv`) is set in `dmtool.config.json` or passed via `--prv`, it is included; otherwise `prv` is omitted.
- `dmt:mint-template`: writes `out/dmt-mint-template.json` with `<DEPLOY_INSCRIPTION_ID>`, `<TICKER>`, `<BLOCK_HEIGHT>` placeholders. Replace before inscribing.

## On‑Chain Workflow (Deploy/Reveal/Mint)

1) Build renderer and inscribe
- Build to `out/renderer.html`; inscribe its contents with the wallet that will own the deploy.

2) Deploy
- Write a deploy template (`dmt:deploy-template`), fill placeholders, and inscribe it from the same wallet.
- Hidden (reveal later): omit the `id` field in the deploy.
- Instant reveal: include `id` with the renderer inscription id.

3) Reveal later
- Re‑inscribe the deploy (same ticker, same element) from the same wallet, now including `id` with the renderer inscription id.
- Renderer inscription must also be owned by the same wallet.

4) Minting
- Each mint is a `dmt-mint` JSON referencing the deploy (`dep`) and providing `blk`.
- If gating is required, include `prv` in deploy and run your privilege authority flow off‑chain; users then inscribe mints after passing checks.

Links
- Ord‑TAP repo: https://github.com/Trac-Systems/ord-tap
- TAP protocol specs: https://github.com/Trac-Systems/tap

## Contribution Tips

- Keep the build generic; do not special‑case trait names.
- If you add encoders/quality options, make them configurable via `dmtool.config.json`.
- Do not add network calls to the build path; only `analyze` should talk to ord‑tap.
- Keep changes incremental and documented in README.
- When adding the compression option, ensure backward compatibility and keep the 350 KB cap prominent in docs.
