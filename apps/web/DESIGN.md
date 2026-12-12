# Design System
Tokens live in `app/globals.css`; palette is private; semantic utilities are the only public vocabulary.

## Palette

| Variable | Light | Dark | Use |
|---|---|---|---|
| `--palette-canvas` | `#f5f4ef` | `#101826` | Page canvas |
| `--palette-ink` | `#20283c` | `#e7ecf4` | Foreground ink |
| `--palette-ink-muted` | `#4a5468` | `#9aa7bd` | Muted ink |
| `--palette-fill` | `#c9cfdd` | `#2a3852` | Neutral fill |
| `--palette-hairline` | `#d6d3c8` | `#243248` | Decorative hairline |
| `--palette-hairline-strong` | `#8f8a79` | `#5a7291` | Control hairline |
| `--palette-interactive` | `#1d6a96` | `#5fb0d4` | Interactive / info primitive |
| `--palette-deep-dive` | `#823f5a` | `#d479a4` | Advanced primitive |
| `--palette-success` | `#175a3c` | `#7fc9a0` | Success primitive |
| `--palette-warning` | `#7a4f00` | `#e0b45c` | Warning primitive |
| `--palette-danger` | `#a81a1a` | `#ef7a7a` | Destructive primitive |
| `--palette-raised` | `#fcfbf8` | `#162031` | Raised (card) primitive |
| `--palette-overlay` | `#fcfbf8` | `#1a2536` | Overlay primitive |
| `--palette-field` | `#fffefb` | `#0c121d` | Field fill primitive |
| Rule | — | — | Primitives are plain `:root` vars, not in `@theme`, so they generate no utilities and are not addressable from JSX. |

## Semantic tokens

| Token | Class example | Primitive | Use |
|---|---|---|---|
| `--color-background` | `bg-background` | `--palette-canvas` | Page background |
| `--color-foreground` | `text-foreground` | `--palette-ink` | Foreground text |
| `--color-muted-foreground` | `text-muted-foreground` | `--palette-ink-muted` | Muted text |
| `--color-card` | `bg-card` | `--palette-raised` | Card surface |
| `--color-card-foreground` | `text-card-foreground` | `--palette-ink` | Text on card |
| `--color-overlay` | `bg-overlay` | `--palette-overlay` | Overlay, panel and toast surface |
| `--color-popover` | `bg-popover` | `--palette-overlay` | Popover, menu and select surface |
| `--color-popover-foreground` | `text-popover-foreground` | `--palette-ink` | Text on popover |
| `--color-field` | `bg-field` | `--palette-field` | Input and textarea fill; the fill (not a border) |
| `--color-primary` | `bg-primary` | `--palette-ink` | Primary fill; `--primary` still maps to ink (remaining debt) |
| `--color-primary-foreground` | `text-primary-foreground` | `--palette-canvas` | Text on primary |
| `--color-secondary` | `bg-secondary` | `--palette-fill` | Secondary fill |
| `--color-secondary-foreground` | `text-secondary-foreground` | `--palette-ink` | Text on secondary |
| `--color-muted` | `bg-muted` | `--palette-fill` | Muted fill |
| `--color-accent` | `bg-accent` | `--palette-fill` | Hover and selected fill |
| `--color-accent-foreground` | `text-accent-foreground` | `--palette-ink` | Text on accent |
| `--color-border` | `border-border` | `--palette-hairline` | Decorative border |
| `--color-border-strong` | `border-border-strong` | `--palette-hairline-strong` | Strong / focus border |
| `--color-border-control` | `border-border-control` | `--palette-hairline-strong` | Control border at rest |
| `--color-input` | `border-input` | `--palette-hairline` | shadcn border alias (border only, never a fill) |
| `--color-ring` | `outline-ring` | `--palette-interactive` | Focus outline colour |
| `--color-info` | `bg-info` | `--palette-interactive` | Info fill |
| `--color-info-foreground` | `text-info-foreground` | `--palette-canvas` | Text on info |
| `--color-success` | `bg-success` | `--palette-success` | Success fill |
| `--color-success-foreground` | `text-success-foreground` | `--palette-canvas` | Text on success |
| `--color-warning` | `bg-warning` | `--palette-warning` | Warning fill |
| `--color-warning-foreground` | `text-warning-foreground` | `--palette-canvas` | Text on warning |
| `--color-destructive` | `bg-destructive` | `--palette-danger` | Destructive fill |
| `--color-destructive-foreground` | `text-destructive-foreground` | `--palette-canvas` | Text on destructive |
| `--color-advanced` | `text-advanced` | `--palette-deep-dive` | Advanced / deep-dive accent |
| `--color-ansi-*` | — | 16 theme vars | Light and dark themes; Shiki and terminal only, never UI chrome |

## Radius

| Key | Value | Use |
|---|---|---|
| `--radius` | `0px` | Bare `rounded` key |
| `--radius-xs` | `0px` | `rounded-xs` key |
| `--radius-sm` | `0px` | `rounded-sm` key |
| `--radius-md` | `0px` | `rounded-md` key |
| `--radius-lg` | `0px` | `rounded-lg` key |
| `--radius-xl` | `0px` | `rounded-xl` key |
| `--radius-2xl` | `0px` | `rounded-2xl` key |
| `--radius-3xl` | `0px` | `rounded-3xl` key |
| `--radius-4xl` | `0px` | `rounded-4xl` key |
| Declaration | Plain `@theme`, declared once | Utilities compile to `var(--radius-*)`; the zeroed keys neutralise third-party shadcn radii |
| Utility | `rounded-none` only | Circles only for avatars and dots |

## Type

| Utility | Definition | Consumers |
|---|---|---|
| `type-display` | `font-serif text-3xl font-semibold md:text-5xl`, `letter-spacing: -0.015em` | `PageHeader` title |
| `type-section` | `font-serif text-xl font-semibold md:text-2xl`, `letter-spacing: -0.015em` | `SectionTitle` |
| `type-title` | `font-sans text-base leading-none font-semibold` | `CardTitle`, `DialogTitle`, `SheetTitle` |
| `type-body` | `font-sans text-base leading-relaxed` | `Input`, `Textarea`, `EmptyState` message, body copy |
| `type-ui` | `font-sans text-sm` | `Button`, `CardDescription`, `TabsTrigger`, menu and select items, dialog and sheet descriptions |
| `mono-label` | `font-mono text-xs` | `Badge`, `Kbd`, `InputGroupText`, `SelectLabel`, `DropdownMenuShortcut`, `TooltipContent`, `Toaster`, `OperationProgress`, apparatus labels |

## Geometry

| Rule | Value |
|---|---|
| Touch target (height) | `min-h-11` below `sm` |
| Touch target (square) | `size-11` (`Button` size `icon`, `IconButton`) |
| Button relaxation | `sm:min-h-0` on `Button` sizes `default` and `lg` only |
| Compact padding | `px-2 py-0.5` (`Badge`), `px-2 py-1.5` (menu and select items) |
| Control padding | `px-3 py-2.5 sm:px-4 sm:py-3` (`Input`, `Textarea`) |
| Button padding | `default`: `px-4 py-2.5 sm:px-6 sm:py-3`; `lg`: `px-6 py-3 sm:px-8 sm:py-4`; `sm`: `px-3 py-1 sm:px-4 sm:py-2` |
| Card padding | `p-4 sm:p-6` |
| Page padding | `site-frame`: `px-4 sm:px-6 lg:px-8`; `site-main`: `p-4 sm:p-6 lg:px-12 lg:py-8` |
| Panel padding | `panel` bare; `SectionFrame`: `p-6 sm:p-8` |
| Case | `uppercase` only in apparatus (`mono-label` contexts); all other text sentence case |

## Borders

| Role | Reference | Use |
|---|---|---|
| Decorative | `border-border` | Default borders, dividers, rules |
| Control | `border-border-control` | Controls at rest (`Input`, `Textarea`, `InputGroup`, `SelectTrigger`, `Checkbox`) |
| Focus | `border-border-strong` | Focused control border |
| Base layer | Bare `border` resolves to `--palette-hairline` | No per-component border colour needed for a bare `border` |

## Surfaces

| Level | Reference | Class | Use |
|---|---|---|---|
| 1 — page | Background token | `bg-background` | Page ground |
| 2 — card | Card token | `bg-card`, `text-card-foreground` | Cards |
| 3 — overlay | Overlay token | `bg-overlay` (`panel`, `Toaster`, `OperationProgress`) | Panels, toasts |
| 3 — popover | Popover token | `bg-popover`, `text-popover-foreground` | Popovers, menus, select content |
| Elevation rule | Two tiers above page | — | Light values coincide; dark separates card from overlay/popover; a component uses its own level or the one directly above |

## Status

| Role | Text | Surface | Border |
|---|---|---|---|
| Destructive | `text-destructive` | `bg-destructive/10` | `border-destructive/40` |
| Success | `text-success` | `bg-success/10` | `border-success/40` |
| Warning (`pending` is always warning) | `text-warning` | `bg-warning/10` | `border-warning/40` |
| Info (`in-progress`, `signal`) | `text-foreground` | `bg-info/10` | `border-info/40` |
| Neutral | `text-muted-foreground` | `bg-accent/25` | `border-border-strong` |
| Advanced | `text-advanced` | `bg-accent/25` | `border-border-strong` |

## Focus

| Case | Utilities | Status |
|---|---|---|
| Required recipe | `focus-ring`: `outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring` | Required on every focusable primitive |
| Inputs | `outline-none` + `transition-colors` + `focus:border-border-strong`; `InputGroup`: `has-[input:focus-visible,textarea:focus-visible]:border-border-strong` | Allowed border-transition focus |
| Ring-based recipes (`ring-*`, `ring-[3px]`, `focus-visible:ring-*` with alpha) | — | Banned |
| Legacy main-token outline recipe (`outline-<legacy main>`) | — | Banned |
| Bare `outline-none` with no visible replacement | — | Banned |

## Component contract

| Primitive | Base utilities | Notes |
|---|---|---|
| `Button` | `inline-flex type-ui shrink-0 items-center justify-center gap-2 whitespace-nowrap font-medium transition-colors rounded-none focus-ring border disabled:pointer-events-none disabled:opacity-50` | `default`: `bg-foreground border-foreground text-background hover:bg-info hover:border-info hover:text-info-foreground`; `destructive`, `outline` (`border-input`), `secondary`, `ghost`, `link` variants; sizes `default`/`lg` carry `min-h-11 sm:min-h-0`, `icon` is `size-11` |
| `IconButton` | `Button` `variant="ghost" size="icon"` + `hover:bg-accent hover:no-underline aria-pressed:bg-accent` | Wrapped in `Tooltip`; `label` supplies `aria-label` and tooltip text |
| `Badge` | `inline-flex mono-label w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-none border px-2 py-0.5 whitespace-nowrap transition-colors` | Variants per Status; `default`/`ghost`: `border-transparent bg-transparent text-foreground` |
| `Card` | `rounded-none border bg-card p-4 text-card-foreground sm:p-6` | `CardTitle`: `type-title`; `CardDescription`: `type-ui text-muted-foreground`; subparts carry no horizontal padding |
| `Input` | `type-body w-full min-w-0 rounded-none border border-border-control bg-field px-3 py-2.5 text-foreground outline-none transition-colors focus:border-border-strong placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 sm:px-4 sm:py-3 min-h-11` | `aria-invalid:border-destructive` |
| `Textarea` | `type-body w-full min-w-0 rounded-none border border-border-control bg-field px-3 py-2.5 text-foreground outline-none transition-colors focus:border-border-strong placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 sm:px-4 sm:py-3 min-h-[88px] resize-y` | `aria-invalid:border-destructive` |
| `InputGroup` | `border-border-control bg-field relative inline-flex min-h-11 w-full min-w-0 items-center border text-foreground transition-colors has-[input:focus-visible,textarea:focus-visible]:border-border-strong` | Group owns border and focus; `InputGroupInput` derives from `Input` with `border-0 bg-transparent`; `InputGroupText`: `mono-label text-muted-foreground` |
| `Checkbox` | `peer size-4 shrink-0 rounded-none border border-border-control shadow-xs transition-shadow focus-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground` | Indicator `grid place-content-center text-current transition-none`, icon `size-3.5` |
| `Kbd` | `mono-label inline-flex h-5 min-w-5 shrink-0 items-center justify-center gap-1 overflow-hidden rounded-none border border-border px-1 leading-none text-muted-foreground whitespace-nowrap select-none` | `KbdGroup`: `inline-flex items-center gap-1 whitespace-nowrap` |
| `Tabs` | Root `group/tabs flex`; `TabsList`: `inline-flex items-center gap-2 rounded-none bg-transparent p-0 text-muted-foreground`; `TabsTrigger`: `type-ui flex min-h-8 cursor-pointer items-center justify-center gap-1.5 rounded-none border px-3 py-2 font-medium transition-colors duration-200 select-none focus-ring disabled:pointer-events-none disabled:opacity-50 border-border bg-accent/25 text-muted-foreground hover:border-border-strong hover:bg-accent/40 data-[selected]:border-foreground data-[selected]:bg-foreground data-[selected]:text-background`; `TabsContent`: `flex-1 focus-ring` | Motion per Motion |
| `Dialog` | `DialogContent`: `t-modal overscroll-contain fixed flex flex-col border shadow-lg outline-none`; overlay: `t-overlay fixed inset-0 bg-foreground/25` | Surface and padding from call site; `DialogTitle`: `type-title`; `DialogDescription`: `type-ui text-muted-foreground`; close is `Button` `ghost`/`icon` |
| `Sheet` | `SheetContent`: `t-sheet overscroll-contain fixed flex flex-col bg-background shadow-lg` plus per-side `border-l`/`border-r`/`border-t`/`border-b` and `w-3/4 sm:max-w-sm` (left/right); overlay: `t-overlay fixed inset-0 bg-foreground/25` | `SheetHeader`/`SheetFooter`: `p-4`; `SheetTitle`: `type-title`; `SheetDescription`: `type-ui text-muted-foreground` |
| `DropdownMenu` | `DropdownMenuContent`/`DropdownMenuSubContent`: `t-menu z-50 overflow-hidden rounded-none border bg-popover p-1 text-popover-foreground shadow-md` (content adds scroll containment); items: `type-ui relative flex cursor-default items-center gap-2 rounded-none px-2 py-1.5 outline-hidden select-none focus:bg-accent focus:text-accent-foreground` | Destructive item: `text-destructive focus:bg-destructive/10`; `DropdownMenuSeparator`: `bg-border`; `DropdownMenuShortcut`: `mono-label text-muted-foreground` |
| `Select` | `SelectTrigger`: `flex w-fit items-center justify-between gap-2 rounded-none border border-border-control bg-transparent px-3 py-2 type-ui whitespace-nowrap shadow-xs transition-[color,box-shadow] focus-ring disabled:cursor-not-allowed disabled:opacity-50 data-placeholder:text-muted-foreground`; `SelectContent`: `rounded-none border bg-popover p-1 text-popover-foreground shadow-md`; `SelectItem`: `type-ui rounded-none py-1.5 pr-8 pl-2 outline-hidden select-none focus:bg-accent focus:text-accent-foreground` | `aria-invalid:border-destructive`; `SelectLabel`: `mono-label text-muted-foreground`; `SelectSeparator`: `bg-border` |
| `Popover` | `PopoverContent`: `t-menu w-72 origin-(--transform-origin) rounded-none border bg-popover p-4 text-popover-foreground shadow-md outline-hidden` | `PopoverHeader`: `type-ui`; `PopoverDescription`: `text-muted-foreground` |
| `Tooltip` | `TooltipContent`: `t-tooltip bg-foreground text-background max-w-64 px-2.5 py-1.5 mono-label leading-relaxed shadow-sm` | Default delay `350` |
| `Toaster` | Toast `mono-label rounded-none border-border-strong bg-overlay text-foreground` | Icons `size-4` per status (success, info, warning, error, loading spin) |
| `EmptyState` | `Card` + `py-12 text-center`; message `type-body text-muted-foreground` | `col-span-full` opt-in only |
| `PageHeader` | Wrapper `relative border-b-2 border-foreground pb-6` (+ `flex flex-col items-start justify-between gap-4 md:flex-row md:items-end` with action); title `type-display text-foreground text-balance` | Action slot `w-full md:w-auto` |
| `SectionTitle` | `type-section text-foreground border-border mb-6 border-b pb-2` | Optional `className` only |
| `SectionFrame` | `panel p-6 sm:p-8` | `showBrackets` adds `CornerBrackets size="size-2" color="border-border-strong"`; `SectionRail`: `mono-label text-muted-foreground` |
| `OperationProgress` | `border-border bg-overlay/85 relative block overflow-hidden border backdrop-blur-sm` + `p-3` compact / `p-4`; error: `border-destructive/30 bg-destructive/5`; bar `bg-muted` with value `bg-primary` / `bg-success` / `bg-destructive` | Title, status, stages, percent chip are `mono-label`; percent chip `tabular-nums`; markers `size-2.5 border` (`bg-foreground`, `bg-destructive`, or pulse `bg-foreground/50`) |

## Layout utilities

| Utility | Definition |
|---|---|
| `page-container` | `mx-auto w-full max-w-6xl space-y-8` |
| `page-container-pb` | `page-container pb-12` |
| `site-frame` | `mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8` |
| `site-main` | `relative flex min-w-0 flex-col overflow-x-clip`, viewport-height minimum, `p-4 sm:p-6 lg:px-12 lg:py-8` unless `data-layout="full-bleed"`; `data-layout="workspace"` reduces top padding |
| `section-label` | `mb-2 inline-block border-b border-border pb-1 type-ui font-semibold tracking-wide text-muted-foreground` |
| `section-divider` | `my-2 h-px w-full bg-border` |
| `display-title` | `font-serif`, `letter-spacing: -0.015em`, `font-weight: 600`, `text-transform: none` |
| `panel` | `relative border border-border bg-overlay/85 backdrop-blur-sm` |
| `editor-panel` | `p-6 mono-label text-muted-foreground` |

## Forbidden

| Pattern | Replacement |
|---|---|
| Raw palette hues (`red-*`, `green-*`, `blue-*`, `yellow-*`, `slate-*`, `gray-*`, `zinc-*`, raw `white`, raw `black`) | Semantic tokens (`text-destructive`, `text-success`, `text-warning`, `bg-card`, `text-foreground`) |
| `bg-white` (and `text-white`, `bg-black`, `text-black`) | `bg-field`, `bg-card`, `bg-background`, `text-foreground`, `text-primary-foreground` |
| `var(--palette-*)` in JSX or CSS classes | Semantic utilities (palette is private) |
| Alpha on text (`text-<role>/<alpha>`) | `text-foreground` or `text-muted-foreground` |
| Alpha on borders or fills | Semantic tokens only, for borders and fills (e.g. `bg-info/10`, `border-info/40`, `bg-overlay/85`); no alpha on text |
| Sub-12px text (`text-[10px]`, `text-[11px]`) | `mono-label` (12px) or `type-ui` (14px) |
| Radii (`rounded-sm`, `rounded-md`, `rounded-lg`, `rounded-xl`, `rounded-[4px]`, `rounded-full` on controls) | `rounded-none` (circles: avatars and dots only) |
| `prose-*` | `article-prose` plus markdown components |
| Separator glyphs (`·`, `\|`) between meta items | Flex/grid `gap` with separate elements; borders where a rule is needed |
| Motion libraries (`framer-motion`, `motion`, GSAP) | CSS recipes per Motion |
| Static corner brackets as decoration | `panel` / `border-border` (brackets only via `SectionFrame` `showBrackets`) |
| `uppercase` outside apparatus | Sentence case with `type-*` / `mono-label` |

## Motion

| File | Recipes |
|---|---|
| `app/globals.css` | `@theme` animations: `target-blink`, `tick-flash`, `tick-banner`, `queue-in`, `queue-out`, `queue-flash`, `hint-in`, `hint-out` |
| `app/transitions.css` | `t-icon` swap, `t-skel` skeleton reveal and pulse, `t-tabs` sliding pill, `t-stagger` text reveal, `t-acc` accordion, `t-resize` card resize, loading/status reveal |
| `app/overlay-transitions.css` | `t-menu` (menu, popover follows it), `t-modal`, `t-overlay` fade, `t-sheet` per-side `translate`, `t-tooltip` |
| `app/homepage-transitions.css` | `t-tilt` card tilt and glare, hero stagger lines |

## Sources

| Area | Path |
|---|---|
| Tokens, type, layout utilities | `app/globals.css` |
| Motion | `app/transitions.css`, `app/overlay-transitions.css`, `app/homepage-transitions.css` |
| Primitives | `components/ui/shadcn/`, `components/ui/icon-button.tsx`, `components/ui/empty-state.tsx`, `components/ui/headings.tsx`, `components/ui/loading-shell-primitives.tsx`, `components/ui/operation-progress.tsx` |
| Layout | `components/layout/` |
