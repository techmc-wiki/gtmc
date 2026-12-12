# Design System

Tokens live in `app/globals.css`; primitives consume them; tables are normative.

## Tokens

| Variable | Light | Dark | Use |
|---|---|---|---|
| `--color-tech-bg` | `#f5f4ef` | `#101826` | Page background |
| `--color-tech-main` | `#4a5468` | `#9aa7bd` | Muted text source |
| `--color-tech-main-dark` | `#20283c` | `#e7ecf4` | Foreground / primary source |
| `--color-tech-accent` | `#c9cfdd` | `#2a3852` | Accent / muted / secondary fill |
| `--color-tech-line` | `#d6d3c8` | `#243248` | Default border source |
| `--color-tech-line-strong` | `#8f8a79` | `#5a7291` | Strong border source |
| `--color-tech-advanced` | `#823f5a` | `#d479a4` | Advanced / deep-dive accent |
| `--color-tech-signal` | `#1d6a96` | `#5fb0d4` | Ring, active signal |
| `--color-tech-signal-ink` | `#f5f4ef` | `#0e1521` | Text on solid signal fill |
| `--color-tech-success` | `#175a3c` | `#7fc9a0` | Success source |
| `--color-tech-warning` | `#7a4f00` | `#e0b45c` | Warning source |
| `--color-tech-danger` | `#a81a1a` | `#ef7a7a` | Destructive source |
| `--color-surface` | `#fcfbf8` | `#162031` | Card surface |
| `--color-surface-overlay` | `#fcfbf8` | `#1a2536` | Overlay / panel surface |
| `--color-surface-input` | `#fffefb` | `#0c121d` | Input surface |
| `--color-surface-modal` | `#fcfbf8` | `#18222f` | Modal / popover surface |
| `--color-ansi-*` (16 vars) | `ANSI palette` | `ANSI palette` | Shiki and terminal output only; outside the semantic layer; never UI chrome |
| `--radius`, `--radius-xs`, `--radius-sm`, `--radius-md`, `--radius-lg`, `--radius-xl`, `--radius-2xl`, `--radius-3xl`, `--radius-4xl` | `0px` | `0px` | Square corners |

## Semantic aliases

| Alias | Tailwind class | Alias of |
|---|---|---|
| `--background` | `bg-background` | `--color-tech-bg` |
| `--foreground` | `text-foreground` | `--color-tech-main-dark` |
| `--card` | `bg-card` | `--color-surface` |
| `--card-foreground` | `text-card-foreground` | `--color-tech-main-dark` |
| `--popover` | `bg-popover` | `--color-surface-modal` |
| `--popover-foreground` | `text-popover-foreground` | `--color-tech-main-dark` |
| `--primary` | `bg-primary` | `--color-tech-main-dark` |
| `--primary-foreground` | `text-primary-foreground` | `--color-tech-bg` |
| `--secondary` | `bg-secondary` | `--color-tech-accent` |
| `--secondary-foreground` | `text-secondary-foreground` | `--color-tech-main-dark` |
| `--muted` | `bg-muted` | `--color-tech-accent` |
| `--muted-foreground` | `text-muted-foreground` | `--color-tech-main` |
| `--accent` | `bg-accent` | `--color-tech-accent` |
| `--accent-foreground` | `text-accent-foreground` | `--color-tech-main-dark` |
| `--border` | `border-border` | `--color-tech-line` |
| `--border-strong` | `border-border-strong` | `--color-tech-line-strong` |
| `--input` | `border-input` | `--color-tech-line` |
| `--ring` | `ring-ring`, `outline-ring` | `--color-tech-signal` |
| `--success` | `bg-success`, `text-success` | `--color-tech-success` |
| `--success-foreground` | `text-success-foreground` | `--color-tech-bg` |
| `--warning` | `bg-warning`, `text-warning` | `--color-tech-warning` |
| `--warning-foreground` | `text-warning-foreground` | `--color-tech-bg` |
| `--destructive` | `bg-destructive`, `text-destructive` | `--color-tech-danger` |
| `--destructive-foreground` | `text-destructive-foreground` | `--color-tech-bg` |

## Type styles

Rule: no ad-hoc `font-*` + `text-*` size pairings outside `app/globals.css` utilities.

| Utility | Definition | Consumers |
|---|---|---|
| `type-display` | `font-serif text-3xl font-semibold md:text-5xl`, `letter-spacing: -0.015em` | `PageHeader` title |
| `type-section` | `font-serif text-xl font-semibold md:text-2xl`, `letter-spacing: -0.015em` | `SectionTitle` |
| `type-title` | `font-sans text-base leading-none font-semibold` | `CardTitle`, panel titles |
| `type-body` | `font-sans text-base leading-relaxed` | `Input`, `Textarea`, body copy, `EmptyState` |
| `type-ui` | `font-sans text-sm` | `Button`, `CardDescription`, menus, tabs, controls |
| `mono-label` | `font-mono text-xs` | `Badge`, `Kbd`, meta labels, apparatus |

## Geometry

Rule: corners are square at every breakpoint and in every theme; circles are limited to avatars and dots.

| Rule | Value |
|---|---|
| Radius tokens | See `## Tokens` |
| Radius utilities | `rounded-none` only |
| Touch targets | `min-h-11` / `size-11` (44px) below `sm`; `sm:min-h-0` on `Button` sizes `default` and `lg`, whose padding already exceeds 36px |
| Compact padding | `px-2 py-0.5`, `px-2 py-1` |
| Control padding | `px-3 py-2.5 sm:px-4 sm:py-3`; `Button` default `px-4 py-2.5 sm:px-6 sm:py-3` |
| Large control padding | `px-6 py-3 sm:px-8 sm:py-4` |
| Card padding | `p-4 sm:p-6` |
| Page padding | `px-4 sm:px-6 lg:px-8`; `site-main` `p-4 sm:p-6 lg:px-12 lg:py-8` |
| Circles | `rounded-full` only for `Avatar`, avatar status dots, and scroll indicator dots; never for panels or controls |
| Radius scale is `0px` | Neutralises inherited shadcn radii from third-party primitives |
| `--radius` | Tailwind base radius key for bare `rounded` |
| `--radius-xs...4xl` | Scale keys for `rounded-*` |
| `@theme inline` radius block | Required: it overrides Tailwind's default 0.25rem+ scale with the `0px` variables; do not delete |

## Borders

| Token | Class | Use |
|---|---|---|
| Base layer | `border` | Every bare `border` utility resolves to `--border`; no per-component border color needed |
| `--border` | `border-border` | Default borders, dividers, inputs at rest |
| `--border-strong` | `border-border-strong` | Emphasised borders, focused input border |
| `--foreground` | `border-foreground` | Maximum-contrast rules and frames |


## Surfaces

Rule: light values coincide by design; dark separates levels by elevation; a component may use only its own level or the one directly above.

| Level | Token | Class | Legal use |
|---|---|---|---|
| Page | `--color-tech-bg` | `bg-background` | Page background |
| Card | `--color-surface` | `bg-card` / `bg-surface` | Cards |
| Overlay | `--color-surface-overlay` | `panel`, `bg-surface-overlay` | Panels, overlays, toasts |
| Modal | `--color-surface-modal` | `bg-popover`, `bg-surface-modal` | Dialogs, popovers, menus |

## Status

Rule: `pending` is always `warning`; signal chips take `text-foreground`, never signal-coloured text.

| Role | Text | Surface | Border |
|---|---|---|---|
| Destructive / error | `text-destructive` | `bg-destructive/10` | `border-destructive/40` |
| Success | `text-success` | `bg-success/10` | `border-success/40` |
| Warning / pending | `text-warning` | `bg-warning/10` | `border-warning/40` |
| Signal / in-progress | `text-foreground` | `bg-tech-signal/10` | `border-tech-signal/40` |
| Neutral | `text-muted-foreground` | `bg-accent/25` | `border-border-strong` |
| Advanced | `text-tech-advanced` | `bg-accent/25` | `border-border-strong` |
| Tooltip / overlay ink | `text-background` | `bg-foreground` | none |

## Focus

Rule: every focusable primitive carries `focus-ring`; no per-component focus recipes.

| Case | Utilities | Status |
|---|---|---|
| Required recipe | `focus-ring`: `outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring` | Required |
| Input, Textarea, InputGroup | `outline-none` + `transition-colors` + `focus:border-border-strong` (or `has-[input:focus-visible]:border-border-strong` on the group) | Allowed border-transition focus |
| `outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tech-main` | — | Banned |
| `outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50` | — | Banned |
| Raw `ring-*`, `ring-[3px]`, `focus-visible:ring-*` recipes | — | Banned |
| `outline-none` with no visible focus replacement | — | Banned |

## Component contract

Rule: primitives compose the utilities below; callers add layout classes only.

| Primitive | Base utilities | Notes |
|---|---|---|
| `Button` | `inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-none border type-ui font-medium focus-ring transition-colors min-h-11 sm:min-h-0` | Variants `default`, `destructive`, `outline`, `secondary`, `ghost`, `link`; semantic tokens only |
| `IconButton` | `Button variant="ghost" size="icon"` (`size-11`) + `hover:bg-accent aria-pressed:bg-accent` | Renders inside `Tooltip`; the label supplies both `aria-label` and the tooltip |
| `Badge` | `inline-flex items-center justify-center gap-1 overflow-hidden rounded-none border px-2 py-0.5 mono-label whitespace-nowrap transition-colors` | Variants per `## Status` |
| `Card` | `rounded-none border bg-card p-4 text-card-foreground sm:p-6` | `CardTitle`: `type-title`; `CardDescription`: `type-ui text-muted-foreground`; subparts carry no horizontal padding |
| `Input` | `type-body w-full min-w-0 rounded-none border border-border bg-surface-input px-3 py-2.5 text-foreground outline-none transition-colors focus:border-border-strong placeholder:text-muted-foreground min-h-11 sm:px-4 sm:py-3` | `aria-invalid:border-destructive` |
| `Textarea` | same as `Input` with `min-h-[88px] resize-y` | `aria-invalid:border-destructive` |
| `InputGroup` | `inline-flex w-full min-w-0 items-center rounded-none border border-border bg-surface-input min-h-11 has-[input:focus-visible,textarea:focus-visible]:border-border-strong` | `InputGroupText`: `mono-label text-muted-foreground` |
| `Kbd` | `mono-label inline-flex h-5 min-w-5 shrink-0 items-center justify-center gap-1 overflow-hidden rounded-none border border-border px-1 leading-none text-muted-foreground whitespace-nowrap select-none` | `KbdGroup`: `inline-flex items-center gap-1 whitespace-nowrap` |
| `Tabs` | `TabsList`: `inline-flex items-center gap-2 rounded-none bg-transparent p-0 text-muted-foreground`; `TabsTrigger`: `type-ui flex min-h-8 items-center justify-center gap-1.5 rounded-none border border-border bg-accent/25 px-3 py-2 font-medium text-muted-foreground hover:border-border-strong hover:bg-accent/40 data-[selected]:border-foreground data-[selected]:bg-foreground data-[selected]:text-background focus-ring`; `TabsContent`: `flex-1 focus-ring` | Motion per `app/transitions.css` |
| `Dialog` | `t-modal overscroll-contain fixed flex flex-col border shadow-lg outline-none`; overlay `t-overlay fixed inset-0 bg-foreground/25` | Surface and padding come from the call site; `DialogTitle` `type-title`; `DialogDescription` `type-ui text-muted-foreground` |
| `Sheet` | `t-sheet overscroll-contain fixed flex flex-col bg-background shadow-lg` plus one side border (`border-l`, `border-r`, `border-t`, `border-b`) | Per-side slide via `translate` |
| `DropdownMenu` | content `t-menu z-50 overflow-x-hidden overflow-y-auto rounded-none border bg-popover p-1 text-popover-foreground shadow-md`; item `type-ui rounded-none px-2 py-1.5 focus:bg-accent focus:text-accent-foreground` | Destructive item uses `text-destructive` and `focus:bg-destructive/10` |
| `Select` | trigger `flex w-fit items-center justify-between gap-2 rounded-none border border-input bg-transparent px-3 py-2 type-ui shadow-xs focus-ring`; content `rounded-none border bg-popover p-1 text-popover-foreground shadow-md`; item `type-ui rounded-none py-1.5 pr-8 pl-2 focus:bg-accent focus:text-accent-foreground` | `aria-invalid:border-destructive` |
| `Popover` | `t-menu w-72 rounded-none border bg-popover p-4 text-popover-foreground shadow-md outline-hidden` | Anchored grow per `app/overlay-transitions.css` |
| `Tooltip` | `t-tooltip bg-foreground text-background max-w-64 px-2.5 py-1.5 mono-label leading-relaxed shadow-sm` | Motion per `app/overlay-transitions.css` |
| `Toaster` | toast `mono-label rounded-none border-border-strong bg-surface-overlay text-foreground` | Status icons use the `success` / `warning` / `destructive` / signal tokens |
| `EmptyState` | `Card` + `py-12 text-center`; message `type-body text-muted-foreground` | `col-span-full` opt-in only |
| `PageHeader` | wrapper `relative border-b-2 border-foreground pb-6`, `flex flex-col items-start justify-between gap-4 md:flex-row md:items-end` when an action is present | Title `type-display text-foreground text-balance` |
| `SectionTitle` | `type-section text-foreground border-border mb-6 border-b pb-2` | Optional `className` only |
| `SectionFrame` | `panel p-6 sm:p-8` | `showBrackets` adds `CornerBrackets size="size-2" color="border-border-strong"`; `SectionRail` is `mono-label text-muted-foreground` |
| `OperationProgress` | `border-border bg-surface-overlay/85 backdrop-blur-sm` + `p-3` compact / `p-4` default, error state `border-destructive/30 bg-destructive/5` | Title, status, stage list, percent chip are `mono-label`; percent chip `tabular-nums` |

## Layout utilities

| Utility | Definition |
|---|---|
| `page-container` | `mx-auto w-full max-w-6xl space-y-8` |
| `page-container-pb` | `page-container pb-12` |
| `site-frame` | `mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8` |
| `site-main` | `relative flex min-w-0 flex-col overflow-x-clip`, `min-height: var(--site-viewport)`, `p-4 sm:p-6 lg:px-12 lg:py-8` unless `data-layout="full-bleed"`; `data-layout="workspace"`: `padding-top: --spacing(2)` |
| `section-label` | `mb-2 inline-block border-b border-border pb-1 type-ui font-semibold tracking-wide text-muted-foreground` |
| `section-divider` | `my-2 h-px w-full bg-border` |
| `display-title` | `font-family: var(--font-serif)`, `letter-spacing: -0.015em`, `font-weight: 600`, `text-transform: none` |
| `panel` | `relative border border-border bg-surface-overlay/85 backdrop-blur-sm` |
| `guide-line` | `border-border` |
| `editor-panel` | `p-6 mono-label text-muted-foreground` |

## Forbidden

Rule: `uppercase` only inside `mono-label` apparatus; all other text is sentence case.

| Pattern | Replacement |
|---|---|
| Raw palette: `red-*`, `green-*`, `blue-*`, `yellow-*`, `white`, `black`, `slate-*`, `gray-*`, `zinc-*` | `destructive` / `success` / `warning` / semantic tokens |
| `bg-white`, `text-white`, `bg-black`, `text-black` | `bg-surface-input`, `bg-surface`, `bg-card`, `text-foreground`, `text-primary-foreground` |
| Alpha on text: `text-tech-main/<alpha>`, `text-<role>/<alpha>` | `text-muted-foreground` or `text-foreground` |
| Alpha on borders and fills | Permitted only for decorative tints; structural borders use `border-border` / `border-border-strong`; panel tints use `bg-accent/25` or `panel` |
| Sub-12px text: `text-[10px]`, `text-[11px]` | `mono-label` (`12px`) or `type-ui` (`14px`) |
| `rounded-lg`, `rounded-md`, `rounded-sm`, `rounded-xs`, `rounded-full`, `rounded-[4px]` | `rounded-none` (circles: avatars and dots only) |
| `prose-*` | `article-prose` + `components/markdown/` |
| Middle-dot `·` / pipe `\|` separators between meta items | Flex/grid `gap` with separate elements; borders where a rule is needed |
| Motion libraries (`framer-motion`, `motion`, GSAP) | CSS recipes in `app/transitions.css`, `app/overlay-transitions.css`, `app/homepage-transitions.css` |
| Static corner brackets as decoration | `panel` / `border-border` |
| `uppercase` outside apparatus | Sentence case with `type-*` / `mono-label` |

## Motion

Rule: CSS recipes only; no motion libraries, no JS orchestration; honor `prefers-reduced-motion`.

| File | Recipes |
|---|---|
| `app/globals.css` | `target-blink`, `tick-flash`, `tick-banner`, `queue-in`, `queue-out`, `queue-flash`, `hint-in`, `hint-out` (`@theme` animations) |
| `app/transitions.css` | `09-icon-swap`, `14-skeleton-reveal`, `16-tabs-sliding`, `18-texts-reveal`, `21-accordion`, `01-card-resize`, loading/status reveal |
| `app/overlay-transitions.css` | `05-menu-dropdown`, `06-modal`, `17-tooltip`, sheet per-side `translate`, popover follows `05-menu-dropdown`, shared overlay fade |
| `app/homepage-transitions.css` | `19-card-tilt`, hero stagger |

## Sources

| Area | Path |
|---|---|
| Tokens, utilities, layout | `app/globals.css` |
| Primitives | `components/ui/` |
| Layout | `components/layout/` |
| Articles | `components/articles/` |
| Markdown | `components/markdown/` |
| Homepage | `app/[locale]/_homepage/` |
| Editor | `components/editor/` |
