# Design System

The system has two layers. The palette holds the only literal colours; it is private, lives in plain `:root` (with dark overrides on `[data-theme="dark"]`), and is deliberately not registered in `@theme`, so it generates no utilities and cannot be reached from JSX. Above it sit the semantic tokens — the entire public vocabulary — declared in `@theme inline`, each pointing at a palette entry. Every colour utility in the app comes from that second layer.

Adding a colour means adding a palette entry and a semantic token. Reaching for a palette var, a raw hue, or a literal hex in a component breaks the contract; the [Forbidden](#forbidden) table lists the replacements.

## Palette

Primitives name a colour's job, not its lightness, because the light and dark values invert. They are never utility names: `--palette-ink` has no `text-palette-ink` class.

| Variable | Light | Dark | Role |
|---|---|---|---|
| `--palette-canvas` | `#f5f4ef` | `#101826` | Page canvas, text on solid fills |
| `--palette-ink` | `#20283c` | `#e7ecf4` | Foreground ink |
| `--palette-ink-muted` | `#4a5468` | `#9aa7bd` | Muted ink |
| `--palette-fill` | `#c9cfdd` | `#2a3852` | Neutral fill |
| `--palette-hairline` | `#d6d3c8` | `#243248` | Decorative hairline |
| `--palette-hairline-strong` | `#8f8a79` | `#5a7291` | Control and focus hairline |
| `--palette-interactive` | `#1d6a96` | `#5fb0d4` | Interactive hue; also info |
| `--palette-deep-dive` | `#823f5a` | `#d479a4` | Advanced / deep-dive accent |
| `--palette-success` | `#175a3c` | `#7fc9a0` | Success |
| `--palette-warning` | `#7a4f00` | `#e0b45c` | Warning |
| `--palette-danger` | `#a81a1a` | `#ef7a7a` | Destructive |
| `--palette-raised` | `#fcfbf8` | `#162031` | Card surface |
| `--palette-overlay` | `#fcfbf8` | `#1a2536` | Overlay, popover, toast surface |
| `--palette-field` | `#fffefb` | `#0c121d` | Input and textarea fill |

The `--color-ansi-*` family is the exception: 16 hues per theme for Shiki and terminal output, kept in plain `@theme` because code blocks name them directly. They are never UI chrome.

## Semantic tokens

| Token | Class example | Primitive | Use |
|---|---|---|---|
| `--color-background` | `bg-background` | `--palette-canvas` | Page background |
| `--color-foreground` | `text-foreground` | `--palette-ink` | Foreground text |
| `--color-muted-foreground` | `text-muted-foreground` | `--palette-ink-muted` | Muted text |
| `--color-card` | `bg-card` | `--palette-raised` | Card surface |
| `--color-card-foreground` | `text-card-foreground` | `--palette-ink` | Text on card |
| `--color-overlay` | `bg-overlay` | `--palette-overlay` | Overlay, panel, toast surface |
| `--color-popover` | `bg-popover` | `--palette-overlay` | Popover, menu, select surface |
| `--color-popover-foreground` | `text-popover-foreground` | `--palette-ink` | Text on popover |
| `--color-field` | `bg-field` | `--palette-field` | Input and textarea fill |
| `--color-primary` | `bg-primary` | `--palette-ink` | Primary fill |
| `--color-primary-foreground` | `text-primary-foreground` | `--palette-canvas` | Text on primary |
| `--color-secondary` | `bg-secondary` | `--palette-fill` | Secondary fill |
| `--color-secondary-foreground` | `text-secondary-foreground` | `--palette-ink` | Text on secondary |
| `--color-muted` | `bg-muted` | `--palette-fill` | Muted fill |
| `--color-accent` | `bg-accent` | `--palette-fill` | Hover and selected fill |
| `--color-accent-foreground` | `text-accent-foreground` | `--palette-ink` | Text on accent |
| `--color-border` | `border-border` | `--palette-hairline` | Decorative border |
| `--color-border-strong` | `border-border-strong` | `--palette-hairline-strong` | Focus border |
| `--color-border-control` | `border-border-control` | `--palette-hairline-strong` | Control border at rest |
| `--color-input` | `border-input` | `--palette-hairline` | shadcn border alias |
| `--color-ring` | `outline-ring` | `--palette-interactive` | Focus outline |
| `--color-info` | `bg-info` | `--palette-interactive` | Info fill |
| `--color-info-foreground` | `text-info-foreground` | `--palette-canvas` | Text on info |
| `--color-success` | `bg-success` | `--palette-success` | Success fill |
| `--color-success-foreground` | `text-success-foreground` | `--palette-canvas` | Text on success |
| `--color-warning` | `bg-warning` | `--palette-warning` | Warning fill |
| `--color-warning-foreground` | `text-warning-foreground` | `--palette-canvas` | Text on warning |
| `--color-destructive` | `bg-destructive` | `--palette-danger` | Destructive fill |
| `--color-destructive-foreground` | `text-destructive-foreground` | `--palette-canvas` | Text on destructive |
| `--color-advanced` | `text-advanced` | `--palette-deep-dive` | Advanced / deep-dive accent |

`--color-field` is a fill and never a border; `--color-input` is the reverse, kept only because shadcn primitives ask for `border-input`. `--color-primary` still resolves to ink rather than the interactive hue, so `bg-primary` is a dark block, not an action colour — that inversion is inherited debt from shadcn's vocabulary, and `--color-info` is where the interactive hue actually lives.

## Radius

Corners are square at every breakpoint and in every theme. All nine keys — `--radius`, `--radius-xs` through `--radius-4xl` — are `0px`, declared once in plain `@theme`. The scale exists rather than being omitted because third-party shadcn primitives still emit `rounded-md` and friends; zeroing the keys makes those classes inert without patching vendored markup. Utilities compile to `var(--radius-*)`, so one declaration governs every radius class, and no component redeclares a radius.

New code writes `rounded-none`. Circles are limited to avatars and status dots (`rounded-full`); panels, controls, and badges never round.

## Type

Six utilities carry every size, family, leading, and tracking decision. The rule is absolute: no ad-hoc `font-*` + `text-*` size pairing outside these definitions.

| Utility | Definition | Consumers |
|---|---|---|
| `type-display` | `font-serif text-3xl font-semibold md:text-5xl`, `letter-spacing: -0.015em` | `PageHeader` title |
| `type-section` | `font-serif text-xl font-semibold md:text-2xl`, `letter-spacing: -0.015em` | `SectionTitle` |
| `type-title` | `font-sans text-base leading-none font-semibold` | `CardTitle`, `DialogTitle`, `SheetTitle` |
| `type-body` | `font-sans text-base leading-relaxed` | `Input`, `Textarea`, `EmptyState` message, body copy |
| `type-ui` | `font-sans text-sm` | `Button`, `CardDescription`, `TabsTrigger`, menu and select items, dialog and sheet descriptions |
| `mono-label` | `font-mono text-xs` | `Badge`, `Kbd`, `InputGroupText`, `SelectLabel`, `DropdownMenuShortcut`, `TooltipContent`, `Toaster`, `OperationProgress`, apparatus labels |

`mono-label` is also the apparatus register: uppercase belongs to it and nowhere else. Every other string is sentence case.

## Geometry

Touch targets are `min-h-11` (44px) or `size-11` for icon controls. `Button` sizes `default` and `lg` relax this below `sm` with `sm:min-h-0`, and only there — density is never an argument for a smaller target elsewhere. `Badge` and menu items are the compact exception, at `px-2 py-0.5` and `px-2 py-1.5`.

| Context | Padding |
|---|---|
| Control (`Input`, `Textarea`) | `px-3 py-2.5 sm:px-4 sm:py-3` |
| `Button` `default` | `px-4 py-2.5 sm:px-6 sm:py-3` |
| `Button` `lg` | `px-6 py-3 sm:px-8 sm:py-4` |
| `Button` `sm` | `px-3 py-1 sm:px-4 sm:py-2` |
| Card | `p-4 sm:p-6` |
| Panel | `panel` bare; `SectionFrame` adds `p-6 sm:p-8` |
| Page | `site-frame`: `px-4 sm:px-6 lg:px-8`; `site-main`: `p-4 sm:p-6 lg:px-12 lg:py-8` |

Below `lg`, articles use the plain page background and only the `site-main` gutters. Heading copy buttons sit to the right of the text with a 44px touch target. At `lg`, the reader rails appear, the article has a bordered `bg-card` surface with `p-8`, and copy buttons move into its left padding.

Show the article skeleton only while entering the reader with no article to display. When switching articles, keep the current article visible and mark the pending link with an `info` underline and tint. Open the destination without scrolling through intervening content.

## Borders

Borders carry three roles and nothing else. Decorative rules use `border-border`; any control at rest uses `border-border-control`, which is the same palette entry as the focus hairline precisely because a resting control has to clear 3:1 against its fill (WCAG 1.4.11) while a divider does not. Focus moves the border to `border-border-strong`. A bare `border` utility already resolves to the decorative hairline through the base layer, so components never set a border colour just to get the default.

## Surfaces

The page ground is `bg-background`. Above it there are two tiers, not three: `bg-card` for cards, and `bg-overlay` / `bg-popover` for panels, toasts, menus, and dialogs. In light mode the raised values coincide with the page; in dark they separate by a few shades, which is why the tiers exist at all. A component uses its own level or the one directly above it and never stacks a third.

| Level | Class | Use |
|---|---|---|
| Page | `bg-background` | Page ground |
| Card | `bg-card`, `text-card-foreground` | Cards |
| Overlay | `bg-overlay`, `text-foreground` | Panels (`panel`), `Toaster`, `OperationProgress` |
| Popover | `bg-popover`, `text-popover-foreground` | Popovers, menus, select content |

## Status

Five roles, each with a text, surface, and border recipe. `pending` is always `warning`; an in-progress or "signal" chip takes `text-foreground` on the info surface rather than info-coloured text, because on a 10% tint the coloured text loses contrast.

Decorative ink — watermarks, `aria-hidden` glyphs, numeral rails, background display type — may use a token alpha as a weight ramp (`/15`–`/35`, or `/0` for hover-revealed affordances). The floor is decorative, never readable: labels, values, and body copy stay at full-strength `text-foreground` or `text-muted-foreground`, whatever their size.

| Role | Text | Surface | Border |
|---|---|---|---|
| Destructive | `text-destructive` | `bg-destructive/10` | `border-destructive/40` |
| Success | `text-success` | `bg-success/10` | `border-success/40` |
| Warning / pending | `text-warning` | `bg-warning/10` | `border-warning/40` |
| Info / in-progress | `text-foreground` | `bg-info/10` | `border-info/40` |
| Neutral | `text-muted-foreground` | `bg-accent/25` | `border-border-strong` |
| Advanced | `text-advanced` | `bg-accent/25` | `border-border-strong` |

Alpha belongs to the semantic layer and only there: `bg-info/10`, `border-info/40`, `bg-overlay/85` are legal because the base colour is a token, so the result stays reviewable in two themes. Alpha on text is never legal; `text-foreground/60` is a contrast bug waiting to happen, so use `text-muted-foreground`.

## Focus

Every focusable primitive carries `focus-ring`, which is a single outline recipe:

```css
outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring
```

Text inputs and textareas are the one allowed alternative: they keep `outline-none` with `transition-colors` and move the border to `border-border-strong` on focus (`InputGroup` does it on the group via `has-[input:focus-visible,textarea:focus-visible]`). Everything else is banned: `ring-*` recipes including `ring-[3px]` with alpha, the legacy main-token outline, and `outline-none` with no visible replacement.

## Component contract

Primitives compose the recipes below; call sites add layout classes only.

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
| Alpha on readable text (`text-<role>/<alpha>`) | `text-foreground` or `text-muted-foreground` |
| Alpha on decorative ink (watermarks, `aria-hidden` glyphs, numeral rails, background display type) | Allowed as a weight ramp on a semantic token: `text-muted-foreground/15`, `text-muted-foreground/0` until hover; never on labels, values, or body copy |
| Radii (`rounded-sm`, `rounded-md`, `rounded-lg`, `rounded-xl`, `rounded-[4px]`, `rounded-full` on controls) | `rounded-none` (circles: avatars and dots only) |
| Sub-12px text (`text-[10px]`, `text-[11px]`) | `mono-label` (12px) or `type-ui` (14px) |
| `prose-*` | `article-prose` plus markdown components |
| Separator glyphs (`·`, `\|`) between meta items | Flex/grid `gap` with separate elements; borders where a rule is needed |
| Motion libraries (`framer-motion`, `motion`, GSAP) | CSS recipes per Motion |
| Static corner brackets as decoration | `panel` / `border-border` (brackets only via `SectionFrame` `showBrackets`) |
| `uppercase` outside apparatus | Sentence case with `type-*` / `mono-label` |

## Motion

Motion is CSS only: no libraries, no JS orchestration, and every recipe honours `prefers-reduced-motion`.

| File | Recipes |
|---|---|
| `app/globals.css` | `@theme` animations: `target-blink`, `tick-flash`, `tick-banner`, `queue-in`, `queue-out`, `queue-flash`, `hint-in`, `hint-out` |
| `app/transitions.css` | `t-icon` swap, `t-skel` skeleton reveal and pulse, `t-tabs` sliding pill, `t-stagger` text reveal, `t-collapse` accordion, `t-resize` card resize, loading/status reveal |
| `app/overlay-transitions.css` | `t-menu` (menu, popover follows it), `t-modal`, `t-overlay` fade, `t-sheet` per-side `translate`, `t-tooltip` |
| `app/homepage-transitions.css` | `t-tilt` card tilt and glare, hero stagger lines |

## Sources

| Area | Path |
|---|---|
| Tokens, type, layout utilities | `app/globals.css` |
| Motion | `app/transitions.css`, `app/overlay-transitions.css`, `app/homepage-transitions.css` |
| Primitives | `components/ui/shadcn/`, `components/ui/icon-button.tsx`, `components/ui/empty-state.tsx`, `components/ui/headings.tsx`, `components/ui/loading-shell-primitives.tsx`, `components/ui/operation-progress.tsx` |
| Layout | `components/layout/` |
