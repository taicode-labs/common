# Cloudflare Dashboard Design Tokens

Last updated: 2026-12-10

The runtime source of truth is [`styles.css`](../styles.css). The token layer is
intentionally split into two levels:

1. **Foundations** — raw values and reusable scales. Tune these for broad changes.
2. **Semantics / compatibility aliases** — stable names consumed by components
   and existing application code. Prefer these in new UI.

`design/tokens.css` remains a standalone visual reference. It mirrors the
runtime public tokens, is not imported by the runtime package, and must be kept
in sync when public token names or product palettes change.

## Quick tuning map

| I want to change… | Edit these tokens |
| --- | --- |
| Page, surface, ink, line colors | `--cf-canvas`, `--cf-surface`, `--cf-ink`, `--cf-line` |
| Primary action and focus | `--cf-primary`, `--cf-primary-hover`, `--cf-focus` |
| Notice brand orange | `--cf-brand`, `--cf-brand-hover`, `--cf-brand-soft` |
| Status colors | `--cf-success*`, `--cf-warning*`, `--cf-danger*`, `--cf-info*` |
| Categorical chart colors | `--cf-chart-1` through `--cf-chart-6` (also exposed as `--chart-cat-1..6`) |
| Body / UI typography scale | `--type-ui-2xs` through `--type-ui-display-md` |
| Sidebar and header geometry | `--layout-sidebar-width`, `--layout-header-height` |
| Page width, gutters, and content density | `--layout-content-max`, `--layout-home-max`, `--layout-page-gutter*`, `--layout-page-header-y`, `--layout-content-gap` |
| Control height | `--control-xs`, `--control-sm`, `--control-md`, `--control-lg` |
| Search field height | `--control-search` |
| Code token colors | `--cf-info` (functions), `--cf-success` (strings), `--cf-warning` (numbers), `--cf-violet` (keywords), `--cf-teal` (types) |
| Navigation / list / table density | `--row-nav`, `--row-menu`, `--row-list`, `--row-table-head` |
| Corner radii | `--radius-ui-2xs`, `--radius-ui-xs`, `--radius-ui-sm`, `--radius-ui-md`, `--radius-ui-lg` |
| Dialog widths | `--dialog-width-sm`, `--dialog-width-md`, `--dialog-width-lg`, `--dialog-width-xl`, `--dialog-width-signin` |
| Popover and modal depth | `--shadow-control`, `--shadow-popover`, `--shadow-overlay` |
| Motion | `--motion-fast`, `--motion-base`, `--ease-standard` |

Dark mode remaps the same semantic tokens under `.dark`. Layout and type scales
are shared unless a dark-specific override is necessary.

## Product color themes

The runtime palette switch is built into `common-web`; applications do not
duplicate palette CSS or write `localStorage` directly.

```tsx
import { useColorTheme, WEB_COLOR_THEMES } from '@taicode/common-web/core'
import { ColorThemeSwitcher } from '@taicode/common-web/ui'

const { colorTheme, setColorTheme, resetColorTheme } = useColorTheme()
```

The kernel mounts `WebColorThemeProvider` automatically. It:

- defaults to `neutral`;
- persists to `web-color-theme` through the app platform;
- writes `<html data-palette="neutral|cloudflare">`;
- ignores invalid stored values and falls back safely;
- keeps light/dark mode independent from the product palette.

`ColorThemeSwitcher` is the reusable popover picker. `WEB_COLOR_THEMES` exposes
the id, display name, description, representative primary color, and brand
accent for labs or custom pickers.

All runtime overrides live in `styles.css` beside the base token layer:

```css
html[data-palette="neutral"] { /* light overrides */ }
html.dark[data-palette="neutral"] { /* dark overrides */ }
```

Only semantic action/brand/status-adjacent tokens are remapped. Components must
continue to consume `--cf-*`, `--primary*`, `--chart-*`, and radius/shadow
tokens; a product palette must never introduce component-level color branches.

Categorical charts are the deliberate exception to palette remapping:
`--chart-1..6` and `--chart-cat-1..6` point at the fixed `--cf-chart-*`
foundation. Switching the product palette changes actions and brand emphasis,
but never turns a multi-series chart monochrome. Status charts keep using the
semantic success / warning / danger / info tokens.

The current geometry baseline was measured from the Cloudflare account
dashboard: `259px` sidebar, `58px` header, `1000px` home-column maximum, and
`32px` desktop gutters. Management/list content deliberately fills the
remaining width instead of centering at a fixed maximum; keep gutter changes in
the layout tokens so Notice and future consumers stay aligned.

## Component usage

Use the semantic color utilities already exposed through the theme:

```tsx
<div className="border-border bg-card text-foreground">
  <Button className="bg-brand text-brand-foreground">Action</Button>
</div>
```

Use token-backed geometry and type utilities:

```tsx
<section className="max-w-(--layout-home-max) px-(--layout-page-gutter)">
  <h1 className="text-ui-display-sm">Heading</h1>
  <p className="text-ui-sm text-muted-foreground">Description</p>
  <input className="h-(--control-md) rounded-(--radius-ui-md)" />
</section>
```

For one-off custom CSS, use `var(--token-name)` instead of a literal value.

## Code blocks

`components/code-block` is the shared read-only code viewer. It handles
lightweight syntax highlighting, optional line numbers, and both vertical and
horizontal scrolling without pulling in a large editor dependency.

```tsx
import { CodeBlock } from '@taicode/common-web/components'

<CodeBlock
  code={generatedCode}
  language="typescript"
  showLineNumbers
  className="flex-1"
/>
```

`language` accepts `typescript`, `go`, `json`, or `text`. The component owns
`min-h-0 overflow-auto`; give it a constrained parent (for example
`flex-1` inside a flex column) when it should fill the remaining dialog or
panel height. Highlight colors are semantic tokens rather than literals:

| Token kind | Semantic variable |
| --- | --- |
| keyword | `--cf-violet` |
| string | `--cf-success` |
| number | `--cf-warning` |
| function | `--cf-info` |
| type | `--cf-teal` |
| comment | `text-muted-foreground` |

The token mapping lives in `components/code-block/index.tsx`; tuning the
palette or dark mode does not require changes in each consumer.

## Global command palette

`components/command-palette` is the reusable runtime for a Cloudflare-style
global quick search. The consumer owns the command list; the provider owns the
dialog, search, keyboard navigation, focus handling, and registration lifecycle.

Register app-level navigation once:

```tsx
<CommandPaletteProvider commands={navigationCommands}>
  {children}
</CommandPaletteProvider>
```

Register or update page-local actions from any descendant:

```tsx
useRegisterCommands([
  {
    id: 'events:create-class',
    title: '创建事件类型',
    group: '当前页面',
    keywords: ['create', 'event type', '事件类型'],
    run: createDialog.open,
  },
])
```

The action contract is exported as `CommandPaletteAction`. Registration is
deduplicated by `id`, labels and keywords refresh automatically, and the
registration is removed on unmount. `⌘K` / `Ctrl+K` toggles the dialog; the
sidebar quick-search control should be a button that calls
`useCommandPalette().open`, not an input that filters the sidebar.

The palette reuses the existing token layer. Its measured recipe is `672px`
wide, `8px` outer radius, a `47px` search header, `8px` body padding, and `36px`
command rows with `8px` radius. Change the dialog width through the consuming
`className`; change colors, radii, and elevation through the `--cf-*`,
`--radius-ui-*`, and `--shadow-*` tokens.

## JSON Schema editor

`components/json-schema-editor` is the shared editor for JSON-object fields such
as event schemas. It keeps a string value contract so it composes with forms and
raw request payloads without imposing a schema library:

```tsx
<JsonSchemaEditor
  value={schema}
  onChange={setSchema}
  placeholder='{"type":"object"}'
/>
```

The component owns:

- JSON parse validation with line/column feedback and root-object enforcement.
- Format and compact actions; both are disabled while the document is invalid.
- A synced line-number gutter, two-space Tab insertion, and a resize handle.
- Valid/invalid status bars using the shared success/destructive tokens.
- `parseJsonSchema(value)` for submit-time validation outside the component.

The editor shell uses base background, `--radius-ui-md`, the shared 10% control
ring, a `40px` toolbar, `13px` monospace code, and a `32px` status footer. Its
invalid state replaces the ring and footer treatment with destructive tokens;
there are no per-page literals to tune.

## Reference tags

`components/reference-tag` is the shared read-only vocabulary for references
between records: event categories, event types, template keys, user IDs, and
similar identifiers.

```tsx
<ReferenceTag mono truncate>{template.key}</ReferenceTag>
```

The base recipe is a `24px` tag with `--radius-ui-sm`, a
`--cf-surface-fill` background, `12px` medium text, and optional monospace for
machine identifiers. `truncate` keeps long IDs inside a table cell without
pushing the action column. Interactive IDs may keep their copy behavior inside
the tag, but the tag itself carries no click semantics.

## Validation

After changing tokens, verify both the stylesheet and the consuming app:

```bash
cd common/packages/web
npm run typecheck
pnpm pack:local

cd ../../../notice
cp ../common/.local-packages/taicode-common-web-4.0.0-beta.113.tgz \
  vendor/taicode-common-web-4.0.0-beta.113.tgz
pnpm --dir packages/console add --save-exact --force \
  "@taicode/common-web@file:../../vendor/taicode-common-web-4.0.0-beta.113.tgz"
pnpm --dir packages/console build
```

The Vite build is mandatory for token changes because TypeScript does not compile
Tailwind utilities. A successful CSS output should contain the generated
`text-ui-*` utilities and the `--type-ui-*` foundation variables.

### Same-version replacement

`pnpm add` will not overwrite an already-installed package folder, even
with `--force`. Replace the directory explicitly and clear Vite’s prebundled
dependency cache, otherwise the browser keeps executing the previous component
classes:

```bash
cd notice
mv node_modules/@taicode/common-web /tmp/common-web-$(date +%s)
mkdir -p node_modules/@taicode/common-web
tar -xzf vendor/taicode-common-web-4.0.0-beta.113.tgz \
  -C node_modules/@taicode/common-web --strip-components=1
mv packages/console/node_modules/.vite /tmp/console-vite-$(date +%s)
```

## Measured Cloudflare recipes (2026-11-30)

These values were read from the live signed-in dashboard with
`getComputedStyle`, not recalled from memory.

### Data table

| Property | Value |
| --- | --- |
| Cell height | `44px` |
| Cell padding | `8px 16px` |
| Cell type | `14px / 21px`, `400`, `rgb(49 49 49)` |
| Head height | `44px` |
| Head type | `13px / 15.29px`, `500`, `#737373` |
| Head background | `#FBFBFB` |
| Row background | `#FFFFFF` |
| Row rules | none |
| Table card (reference) | white, `8px` radius, `1px rgb(0 0 0 / 10%)` ring, `0 1px 2px rgb(0 0 0 / 5%)` |

The 44px row depends on `28px` action buttons inside `8px` vertical padding.
Shared table styles therefore clamp `data-size="sm"` buttons inside table cells
to `1.75rem`.

The component recipe now differs from the measured Cloudflare reference: the
current table card uses `--radius-ui-lg` (`12px`) and a `44px`
`SurfaceCardHeader`. Local search, column settings, and bulk actions share that
one header; sortable and filterable column affordances live in `thead`. Page
conditions belong in `FilterBar`, not in the table header.

### Card

| Property | Value |
| --- | --- |
| Surface | `--cf-surface` |
| Radius | `12px` (`--radius-ui-lg`) |
| Ring | `1px var(--cf-line-overlay)` |
| Shadow | `0 1px 2px rgb(0 0 0 / 5%)` |
| Header height | `44px` (`h-11`) |
| Header padding | `0 16px 8px` (`px-4 pb-2`) |
| Header controls | `26px` (`--control-card-head`) |
| Content inset | `pt-2 pb-4`, pulled up by `-mt-2`, `rounded-t-(--radius-ui-lg)` |
| Header background | `--cf-surface-elevated` |
| Header title | `--type-ui-sm`, `500`, `--cf-ink-muted` |

### Buttons and controls

| Property | Value |
| --- | --- |
| Toolbar button height | `32px` |
| Dialog button height | `36px` |
| Radius | `8px` |
| Type | `14px / 20px`, `500`, padding `0 12px` |
| Primary fill | `#619EFF` |
| Primary hover | `#4F8FFF` |
| Primary ring | `#045EDE` |
| Primary gradient | none |
| Outline surface | white + 10% ring + `0 1px 2px rgb(0 0 0 / 5%)` |
| Input height | `36px` |
| Input padding | `1px 12px` |
| Input ring | 10% black |

### Dialog

| Property | Value |
| --- | --- |
| Default width | `448px` |
| Top offset | `64px` |
| Outer padding | `6px` |
| Outer radius | `12px` |
| Outer background | `#F8F8F8` |
| Inner radius | `8px` |
| Inner ring | `1px #E5E5E5` |
| Title | `16px / 24px`, `600` |
| Description | `14px / 21px` |
| Body padding | `16px` |
| Footer | elevated strip, `36px` buttons |
| Scrim | `#F3F3F3` at 80% |
| Mobile | bottom sheet, max `85dvh` |

### Tabs

| Property | Value |
| --- | --- |
| Track height | `36px` |
| Track radius | `8px` |
| Track background | `#F5F5F5` |
| Track padding | `2px` |
| Track ring | none |
| Item height | `32px` |
| Item radius | `6px` |
| Item padding | `0 10px` |
| Item type | `14px / 21px`, `500` |
| Active pill | white + 10% ring + `0 1px 3px rgb(0 0 0 / 10%), 0 1px 2px -1px rgb(0 0 0 / 10%)` |

### Popover

| Property | Value |
| --- | --- |
| Radius | `8px` |
| Ring | `1px rgb(0 0 0 / 10%)` |
| Padding | `16px` |
| Gap | `12px` |
| Shadow | `0 10px 15px -3px rgb(0 0 0 / 10%), 0 4px 6px -4px rgb(0 0 0 / 10%)` |

### Badge

| Property | Value |
| --- | --- |
| Height | `20px` |
| Type | `12px / 16px` |
| Radius | pill (or `4px` for numeric counters) |
| Neutral fill | `#E5E5E5` |

### Command palette

| Property | Value |
| --- | --- |
| Dialog width | `672px` |
| Dialog radius | `8px` |
| Header | `47px`; `12px 16px` padding |
| Body padding | `8px` |
| Body ring | `1px #EEEEEE` |
| Command row | `36px`, `8px` radius, `6px 8px` padding |
| Sidebar trigger | `32px`, `8px` radius, white, 10% ring, `0 1px 2px rgb(0 0 0 / 5%)` |

## Token gaps to close next

- `--shadow-segment`: currently the active-tab shadow is an inline arbitrary
  value in `tabs.tsx`; promote it once the final recipe is locked.
- Compact toolbar control (`32px`) is not yet a named button size; page
  toolbars should use it explicitly.
- Dark-mode equivalents for `--cf-surface-elevated` and `--cf-primary-fill`
  exist but have not been measured against Cloudflare dark mode.

## Reference tag tones

Data references (event class, category, template key, record user ID) should
read as *which object is this*, not as a status. `ReferenceTag` therefore
derives a stable hue from the business key instead of hard-coding a colour at
each call site.

| Token | Light | Dark |
| --- | --- | --- |
| `--cf-violet-500` / `--cf-violet` | `#6d28d9` | `#b9a2ff` |
| `--cf-violet-100` / `--cf-violet-soft` | `#ede9fe` | `#241d3b` |
| `--cf-teal-500` / `--cf-teal` | `#0f766e` | `#6fd8ca` |
| `--cf-teal-100` / `--cf-teal-soft` | `#dcf5f1` | `#122e2b` |

Contract:

- `getReferenceTagToneClassName(key)` hashes with FNV-1a and maps to a fixed
  seven-slot palette: info, success, warning, brand, danger, violet, teal.
- The same string always resolves to the same slot across renders, sorting and
  reloads; there is no per-request randomness.
- Pass `toneKey={businessKey}` when the visible label can change (category
  names, class names). Without it the tag falls back to the children text.
- `neutral` opts out and keeps the filled grey surface for cases where colour
  would compete with a real status badge.
- `CopyableId` reuses the same helper, keyed by the full ID, so an ID and its
  surrounding registry row share a colour family.

