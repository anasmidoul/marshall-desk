# MarshallDesk design system

How MarshallDesk looks and how its UI is built. Tokens live in [`apps/web/app/globals.css`](../apps/web/app/globals.css); components live in [`apps/web/components/ui/`](../apps/web/components/ui/) (shadcn/ui) and [`apps/web/components/landing/`](../apps/web/components/landing/). Product behaviour is in [PRD.md](../PRD.md); technologies and versions are in [TECH-STACK.md](TECH-STACK.md).

## Principles

1. **Build on the primitives.** Next.js, Tailwind CSS v4 and shadcn/ui (Base UI) are the foundation. Every interactive element starts as a shadcn component; when it needs a new look, add a **variant** to that component's `cva` definition in `components/ui/`. Page code passes variants, and uses `className` only for layout (position, spacing, width).
2. **Tokens, never raw values.** Colors, shadows, easing and animations are theme tokens. Components reference token utilities (`bg-pill`, `shadow-glow`), never hex codes.
3. **One composition per screen.** The landing page is a single viewport: header, hero, stats over a video. No cards in the hero.
4. **Honest copy.** Every claim on a page must be true of the product as specified in the PRD: no invented customers, logos or metrics. Use [GLOSSARY.md](../GLOSSARY.md) terms; in product UI the agent appears under its configured name, and the label "AI" is not used.
5. **Motion that settles.** Elements arrive once, quickly, and then stay still. Everything respects `prefers-reduced-motion`.

## Surfaces

MarshallDesk has two visual surfaces that share fonts and primitives but not colors.

| Surface | Where | Look |
| --- | --- | --- |
| **Marketing** | Landing page (`app/page.tsx`) | Black, full-bleed video, white and charcoal pills, dot-matrix display type, soft white glow on the primary action |
| **Product** | Dashboard, widget iframe, auth | shadcn `base-nova` neutral theme (light), semantic tokens; the widget is tinted by the workspace's chosen color preset |

## Typography

| Role | Font | Loaded via | Used for |
| --- | --- | --- | --- |
MarshallDesk uses the Geist family everywhere, self-hosted through `next/font/google`.

| Role | Font | Loaded in | Used for |
| --- | --- | --- | --- |
| UI | **Geist** 400 / 500 / 600 (`--font-sans`) | Root layout | All interface text, body copy, buttons, numbers |
| Display | **Geist Pixel** (`--font-display` → `--font-geist-pixel`) | Landing page | Headlines and stat glyphs only |
| Code | **Geist Mono** (`--font-mono`) | Root layout | Code, embed snippets |

### Marketing type scale

| Element | Size | Tracking | Leading |
| --- | --- | --- | --- |
| Headline (display, 2 lines, `nowrap`) | `clamp(30px, 9vw, 46px)` below 720 px; `clamp(28px, 6.2vw, 80px)` from 720 px | −0.04em ≤ 420 px, −0.03em < 720 px, −0.04em ≥ 720 px | 1.04 / 1.05 / 1.12 |
| Subhead | `clamp(13.5px + 2pt, 1.55vw + 2pt, 16.5px + 2pt)` | normal | 1.55 |
| Nav links, nav buttons | `clamp(13px, 1.4vw, 15px)`, weight 500 | −0.01em | — |
| CTA | `clamp(13.5px, 1.5vw, 14.5px)`, weight 600 | — | — |
| Trust pill | `clamp(12px, 1.4vw, 13.5px)` (12 px on mobile), weight 500 | — | — |
| Stat glyph (display) | `clamp(22px, 3vw, 33px)` | — | 1 |
| Stat value | `clamp(18px, 2.2vw, 26px)`, weight 500, tabular numbers | −0.025em | — |
| Stat label | `clamp(11px, 1.2vw, 12.5px)` | — | — |

Headlines stay solid white: no gradients, shimmer or scan effects.

## Color

### Marketing tokens

Defined in the `@theme` block of `globals.css`; each becomes a Tailwind utility (`bg-*`, `text-*`, `border-*`).

| Token | Value | Use |
| --- | --- | --- |
| `ink` | `#000000` | Page background; text on white |
| `ink-foreground` | `#ffffff` | Headline, values, white pills, brand disc |
| `ink-muted` | `#8e8e8e` | Stat labels |
| `ink-subtle` | `#d0d0d0` | Subhead (at 80% opacity) |
| `nav-foreground` | `#2e2e2e` | Nav link text on the white pill |
| `pill` | `#28282a` | Dark pills: sign in, menu trigger, trust ring and pill |
| `pill-hover` | `#323234` | Dark pill hover |
| `pill-foreground` | `#c8c8c8` | Text on dark pills |
| `pill-border` | `rgb(255 255 255 / 0.4)` | Outline of trust rings and trust pill |
| `pill-muted` | `#c4c2c3` | Trust pill text |

### Product tokens

The shadcn semantic tokens (`background`, `foreground`, `primary`, `secondary`, `muted`, `accent`, `destructive`, `border`, `input`, `ring`, `card`, `popover`, `sidebar-*`, `chart-*`) in the `base-nova` neutral palette, with light values in `:root` and dark values in `.dark`. Product UI uses only these.

### Widget color presets

The widget is tinted with one of eight presets the owner picks (PRD): blue, indigo, violet, pink, red, orange, green, slate. Exact values are set when the widget is built; they will be added here as tokens.

## Elevation and effects

| Token | Value | Use |
| --- | --- | --- |
| `shadow-nav` | `0 4px 14px rgb(0 0 0 / 0.16)` | Brand disc, nav pill, dark pills. Keep it soft. |
| `shadow-sheet` | `0 20px 60px rgb(0 0 0 / 0.45)` | Mobile menu sheet |
| `shadow-glow` | white ring + 22 px and 44 px white blur | Primary CTA at rest |
| `shadow-glow-strong` | stronger version | Primary CTA on hover |
| `text-shadow-headline` | `0 2px 28px rgb(0 0 0 / 0.4)` | Headline legibility over bright video frames |
| `text-shadow-body` | `0 1px 14px rgb(0 0 0 / 0.35)` | Subhead legibility |

**Radius:** pills and discs are fully round; the mobile menu sheet is 28 px; product UI follows the shadcn scale (`--radius: 0.625rem`).

## Layout

- **Breakpoint `tablet` = 720 px (45rem).** Below it: burger menu, 2×2 stats. Other one-offs: `max-[420px]` for the smallest phones, `max-height: 700px` to tighten hero spacing.
- **Widths:** header 720 px, nav pill 430 px, hero 900 px, stats 920 px.
- **Page padding:** `clamp(16px, 2.4vh, 28px)` vertical, `clamp(14px, 3vw, 32px)` horizontal.
- **Landing composition:** `h-dvh`, `overflow-hidden`, column of header (fixed height), hero (fills the rest, centered), stats (fixed height). The video sits behind at `inset-0`; header, hero and stats sit above it. The header is `z-60` so the menu button stays above the menu overlay.

## Motion

| Token | Definition | Used by |
| --- | --- | --- |
| `ease-out-expo` | `cubic-bezier(0.22, 1, 0.36, 1)` | Every entrance |
| `animate-slide-down` | 0.7 s, from −18 px | Header |
| `animate-reveal` | 0.85 s, from 22 px down, 98% scale, 6 px blur | Trust row, subhead, stats |
| `animate-reveal-pulse` | 1 s, reveal that overshoots to 104% | Primary CTA |
| `animate-headline-fade` | 0.85 s, from 14 px down | Each headline line |
| `animate-link-in` | 0.4 s, from 8 px down | Mobile menu links |

- **Stagger** with inline `animationDelay`: trust 0.05 s → headline lines 0.12 s / 0.3 s → subhead 0.28 s → CTA 0.4 s → stats 0.5 s + 0.08 s each.
- **Count-up:** stat values ease out (cubic) from 0 once, when the row first enters the viewport (25% visible); duration 1500 ms + 80 ms per item, start 480 ms + 90 ms per item.
- **Hover:** small lifts only (−1 to −4 px, ≤ 4% scale).
- **Reduced motion:** every entrance has `motion-reduce:animate-none`, and stats show their final values immediately.

## Components

### shadcn primitives and their marketing variants

| Component | Variant / prop | Look | Used for |
| --- | --- | --- | --- |
| `Button` | `variant="glow"` + `size="cta"` | White pill, black semibold text, white glow | Primary call to action on dark |
| `Button` | `variant="pill"` + `size="nav"` | Charcoal pill matching the nav height | Sign in |
| `Button` | `variant="pill"` + `size="icon-nav"` | 48 px charcoal disc; turns white while its popup is open (`data-popup-open`) | Mobile menu trigger |
| `Badge` | `variant="pill"` | Charcoal outlined pill sized by `--trust-size` | Trust statement |
| `Avatar` | `variant="ring"` | Charcoal outlined ring with a white inner disc; icons size to the ring | Trust row avatars |
| `NavigationMenuLink` | `variant="pill"` | Dimmed label (50% → 75% hover → 100% active), three-dot active marker | Header and mobile menu links |
| `SheetContent` | `overlayClassName` | Lets a sheet set its own overlay tint and blur | Mobile menu (`bg-ink/60`, 6 px blur) |

Links that look like buttons use `buttonVariants(...)` on Next.js `<Link>`. Base UI composes with the `render` prop, not `asChild`.

Add components with `pnpm dlx shadcn@latest add <name>` from `apps/web`; decline overwrites of existing files, because they carry these variants.

### Landing composition (`components/landing/`)

| File | Role |
| --- | --- |
| `content.tsx` | All landing copy: nav, trust row, headline, subhead, CTA, stats |
| `background-video.tsx` | Decorative full-bleed looping video |
| `brand-mark.tsx` | Circular brand disc (placeholder glyph until a real logo exists) |
| `site-header.tsx` | Brand mark, nav pill, sign in, mobile burger + menu sheet |
| `hero.tsx` | Trust row, headline, subhead, CTA |
| `stats.tsx` | Four counting metrics |

## Voice

- Short, concrete, second person: "Add one widget to your site."
- Lead with the owner's gain: time back. The agent handles routine questions so the owner doesn't have to sit in the dashboard ("Stop Answering The Same Questions").
- Name what the product does, not adjectives about it.
- Headline: two short lines in title case that fit on one line each.
- Claims trace back to the PRD; landing stats state product facts or PRD targets.

## Assets

- **Logo:** none yet; the brand disc shows a lucide `MessageCircle` glyph. Replace `brand-mark.tsx` when a real mark exists.
- **Background video:** hosted externally on CloudFront (URL in `background-video.tsx`).
- **Icons:** `lucide-react`, at the size the parent component sets.
