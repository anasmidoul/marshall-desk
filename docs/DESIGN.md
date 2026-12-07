# MarshallDesk design system

How MarshallDesk looks and how its UI is built. Tokens live in [`apps/web/app/globals.css`](../apps/web/app/globals.css); components live in [`apps/web/components/ui/`](../apps/web/components/ui/) (shadcn/ui) and [`apps/web/components/landing/`](../apps/web/components/landing/). Product behaviour is in [PRD.md](../PRD.md); technologies and versions are in [TECH-STACK.md](TECH-STACK.md).

## Principles

1. **Build on the primitives.** Next.js, Tailwind CSS v4 and shadcn/ui (Base UI) are the foundation. Every interactive element starts as a shadcn component; when it needs a new look, add a **variant** to that component's `cva` definition in `components/ui/`. Page code passes variants, and uses `className` only for layout (position, spacing, width).
2. **Tokens, never raw values.** Colors, shadows, easing and animations are theme tokens. Components reference token utilities (`bg-pill`, `shadow-glow`), never hex codes. The two exceptions are Google's four-color "G" in `components/auth/google-button.tsx`, which keeps Google's brand hex fills as their guidelines require, and syntax colors, which come from the Shiki theme in `components/widget-settings/code-block.tsx`.
3. **One composition per screen.** The landing page is a single viewport: header, hero, stats over a video. No cards in the hero (auth forms do sit in a card).
4. **Honest copy.** Every claim on a page must be true of the product as specified in the PRD: no invented customers, logos or metrics. Use [GLOSSARY.md](../GLOSSARY.md) terms; in product UI the agent appears under its configured name, and the label "AI" is not used.
5. **Motion that settles.** Elements arrive once, quickly, and then stay still. Everything respects `prefers-reduced-motion`.

## Surfaces

MarshallDesk has two visual surfaces that share fonts and primitives but not colors.

| Surface       | Where                          | Look                                                                                                                   |
| ------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| **Marketing** | Landing page (`app/page.tsx`)  | Black, full-bleed video, white and charcoal pills, dot-matrix display type, soft white glow on the primary action      |
| **Product**   | Dashboard, widget iframe, auth form column | shadcn `base-nova` theme, light and dark (`next-themes`), semantic tokens. The widget is tinted by the workspace's chosen color preset, and the dashboard takes that color as its accent; the auth column stays neutral |

The auth layout joins the two: a product form column beside a marketing panel.

## Typography

MarshallDesk uses the Geist family everywhere, self-hosted through `next/font/google`.

| Role    | Font                                                      | Loaded in    | Used for                                        |
| ------- | --------------------------------------------------------- | ------------ | ----------------------------------------------- |
| UI      | **Geist** 400 / 500 / 600 (`--font-sans`)                 | Root layout  | All interface text, body copy, buttons, numbers |
| Display | **Geist Pixel** (`--font-display` → `--font-geist-pixel`, defined in `lib/fonts.ts`) | Root layout | Marketing headlines and stat glyphs; dashboard eyebrows and the widget header's name |
| Code    | **Geist Mono** (`--font-mono`)                            | Root layout  | Code, embed snippets                            |

### Dashboard eyebrows

`Eyebrow` and `eyebrowVariants` (`components/ui/eyebrow.tsx`; `accent` by default, or `muted`) set a few uppercase words in Geist Pixel at 13 px: "Settings" above the Home title, the setup progress, "Live preview", the inbox list's waiting count and its detail groups. The one other use of the display face in product UI is the name in the widget header. Page titles, section headings, form labels and body copy stay in Geist.

### Marketing type scale

| Element                               | Size                                                                          | Tracking                                             | Leading            |
| ------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------ |
| Headline (display, 2 lines, `nowrap`) | `clamp(30px, 9vw, 46px)` below 720 px; `clamp(28px, 6.2vw, 80px)` from 720 px | −0.04em ≤ 420 px, −0.03em < 720 px, −0.04em ≥ 720 px | 1.04 / 1.05 / 1.12 |
| Subhead                               | `clamp(13.5px + 2pt, 1.55vw + 2pt, 16.5px + 2pt)`                             | normal                                               | 1.55               |
| Nav links, nav buttons                | `clamp(13px, 1.4vw, 15px)`, weight 500                                        | −0.01em                                              | —                  |
| CTA                                   | `clamp(13.5px, 1.5vw, 14.5px)`, weight 600                                    | —                                                    | —                  |
| Trust pill                            | `clamp(12px, 1.4vw, 13.5px)` (12 px on mobile), weight 500                    | —                                                    | —                  |
| Stat glyph (display)                  | `clamp(22px, 3vw, 33px)`                                                      | —                                                    | 1                  |
| Stat value                            | `clamp(18px, 2.2vw, 26px)`, weight 500, tabular numbers                       | −0.025em                                             | —                  |
| Stat label                            | `clamp(11px, 1.2vw, 12.5px)`                                                  | —                                                    | —                  |

Headlines stay solid white: no gradients, shimmer or scan effects.

## Color

### Marketing tokens

Defined in the `@theme` block of `globals.css`; each becomes a Tailwind utility (`bg-*`, `text-*`, `border-*`).

| Token             | Value                    | Use                                                    |
| ----------------- | ------------------------ | ------------------------------------------------------ |
| `ink`             | `#000000`                | Page background; text on white                         |
| `ink-foreground`  | `#ffffff`                | Headline, values, white pills, brand disc              |
| `ink-muted`       | `#8e8e8e`                | Stat labels                                            |
| `ink-subtle`      | `#d0d0d0`                | Subhead (at 80% opacity)                               |
| `nav-foreground`  | `#2e2e2e`                | Nav link text on the white pill                        |
| `pill`            | `#28282a`                | Dark pills: sign in, menu trigger, trust ring and pill |
| `pill-hover`      | `#323234`                | Dark pill hover                                        |
| `pill-foreground` | `#c8c8c8`                | Text on dark pills                                     |
| `pill-border`     | `rgb(255 255 255 / 0.4)` | Outline of trust rings and trust pill                  |
| `pill-muted`      | `#c4c2c3`                | Trust pill text                                        |

### Product tokens

The shadcn semantic tokens (`background`, `foreground`, `primary`, `secondary`, `muted`, `accent`, `destructive`, `border`, `input`, `ring`, `card`, `popover`, `sidebar-*`, `chart-*`) in the `base-nova` neutral palette, with light values in `:root` and dark values in `.dark`. Product UI uses these plus the accent, status and code tokens below. Landing and auth pages stay monochrome.

### Dashboard accent

The workspace's widget color is the dashboard's accent. `DashboardAccentProvider` (`components/dashboard/accent-provider.tsx`) sets `data-accent` on a wrapper (for the server render) and on `<html>` (for sheets, dialogs and menus), and removes it on leaving the dashboard. The dashboard layout reads the saved color from `dashboard.settings.get`; on Home the accent follows the color as it autosaves.

All eight presets become the accent. On `orange` and `green`, `primary-foreground` is a dark shade, as in the widget; `slate` lightens to slate-500 in dark mode so it stays visible.

| Token          | Under `data-accent`                        | Use                                                                                  |
| -------------- | ------------------------------------------ | ------------------------------------------------------------------------------------ |
| `primary`, `ring`, `sidebar-primary`, `sidebar-ring` | the accent           | Primary buttons, switch, focus rings, brand disc, owner bubbles, selected tiles       |
| `primary-text` | a darker shade (lighter in dark mode)      | Accent-colored text: active nav item, eyebrows, the next setup step                   |
| `primary-soft` | a soft fill                                | Active nav item, selected conversation, the next setup step                           |
| `surface-tint` | a few percent of accent on `background`    | The page behind the cards on Home and Inbox. Cards and panes keep `card`             |

Outside the dashboard these three fall back to `foreground`, `muted` and `background`.

### Widget color presets

The widget is tinted with one of eight presets the owner picks (PRD); there is no custom hex. Any element with `data-widget-color="<preset>"` sets `--widget` and `--widget-foreground` for itself and its children (rules at the end of `globals.css`); inside it, use the `bg-widget`, `text-widget-foreground`, `border-widget` and `ring-widget` utilities.

| Preset   | Value (`--widget`)               |
| -------- | -------------------------------- |
| `blue`   | Tailwind blue-600, `oklch(0.546 0.245 262.881)` |
| `indigo` | Tailwind indigo-600, `oklch(0.511 0.262 276.966)` |
| `violet` | Tailwind violet-600, `oklch(0.541 0.281 293.009)` |
| `pink`   | Tailwind pink-700, `oklch(0.525 0.223 3.958)` |
| `red`    | Tailwind red-600, `oklch(0.577 0.245 27.325)` |
| `orange` | Tailwind orange-700, `oklch(0.553 0.195 38.402)` |
| `green`  | Tailwind green-700, `oklch(0.527 0.154 150.069)` |
| `slate`  | Tailwind slate-700, `oklch(0.372 0.044 257.287)` |

`--widget-foreground` is near-white, except dark on `orange` and `green` (`WIDGET_DARK_TEXT`). The values are literal because Tailwind v4 drops theme variables nothing uses.

### Status tokens

Color beyond the accent is kept for two things; there is no orange or amber status. Values for light and dark are in `:root` and `.dark`.

| Tokens                           | Meaning                                  |
| -------------------------------- | ---------------------------------------- |
| `success` / `success-foreground` | A source is Ready                        |
| `destructive`                    | Failed                                   |
| `online`                         | The dot on the agent switch while it's on |

Conversation states are told apart by the accent and neutrals only: Waiting is a solid `primary` badge (the one that needs the owner), Human an accent outline, Agent and Closed grey.

### Code tokens

`code` and `code-muted` are the install snippet's dark surface and line numbers, the same in both themes.

## Elevation and effects

| Token                  | Value                                   | Use                                             |
| ---------------------- | --------------------------------------- | ----------------------------------------------- |
| `shadow-nav`           | `0 4px 14px rgb(0 0 0 / 0.16)`          | Brand disc, nav pill, dark pills. Keep it soft. |
| `shadow-sheet`         | `0 20px 60px rgb(0 0 0 / 0.45)`         | Mobile menu sheet                               |
| `shadow-card`          | 1 px contact shadow + wide soft drop    | Auth card                                       |
| `shadow-glow`          | white ring + 22 px and 44 px white blur | Primary CTA at rest                             |
| `shadow-glow-strong`   | stronger version                        | Primary CTA on hover                            |
| `shadow-widget`        | 1 px contact shadow + deep soft drop    | The widget panel                                |
| `text-shadow-headline` | `0 2px 28px rgb(0 0 0 / 0.4)`           | Headline legibility over bright video frames    |
| `text-shadow-body`     | `0 1px 14px rgb(0 0 0 / 0.35)`          | Subhead legibility                              |

`bg-dot-matrix` is a utility, not a token: a faint 14 px dot grid in `foreground` that fades from the center, behind the auth card.

Two utilities support the widget color: `bg-widget-wash` (a soft glow behind the preview; needs a `data-widget-color` ancestor) and `bg-agent-avatar` (the background of a tinted generated avatar: the widget color inside the widget, `primary` elsewhere, lighter toward the top). `--widget-foreground` is near-white on every preset (each meets 4.5:1 with white text; that's why pink, orange and green use their 700 shades).

**Radius:** pills and discs are fully round; the mobile menu sheet is 28 px; product UI follows the shadcn scale (`--radius: 0.625rem`).

## Layout

- **Breakpoint `tablet` = 720 px (45rem).** Below it: burger menu, 2×2 stats. Other one-offs: `max-[420px]` for the smallest phones, `max-height: 700px` to tighten hero spacing.
- **Widths:** header 720 px, nav pill 430 px, hero 900 px, stats 920 px.
- **Page padding:** `clamp(16px, 2.4vh, 28px)` vertical, `clamp(14px, 3vw, 32px)` horizontal.
- **Landing composition:** `h-dvh`, `overflow-hidden`, column of header (fixed height), hero (fills the rest, centered), stats (fixed height). The video sits behind at `inset-0`; header, hero and stats sit above it. The header is `z-60` so the menu button stays above the menu overlay.

## Motion

| Token                   | Definition                                    | Used by                   |
| ----------------------- | --------------------------------------------- | ------------------------- |
| `ease-out-expo`         | `cubic-bezier(0.22, 1, 0.36, 1)`              | Every entrance            |
| `animate-slide-down`    | 0.7 s, from −18 px                            | Header                    |
| `animate-reveal`        | 0.85 s, from 22 px down, 98% scale, 6 px blur | Trust row, subhead, CTA, stats |
| `animate-headline-fade` | 0.85 s, from 14 px down                       | Each headline line        |
| `animate-link-in`       | 0.4 s, from 8 px down                         | Mobile menu links         |

- **Stagger** with inline `animationDelay`: trust 0.05 s → headline lines 0.12 s / 0.3 s → subhead 0.28 s → CTA 0.4 s → stats 0.5 s + 0.08 s each.
- **Count-up:** stat values ease out (cubic) from 0 once, when the row first enters the viewport (25% visible); duration 1500 ms + 80 ms per item, start 480 ms + 90 ms per item.
- **Hover:** small lifts only (−1 to −4 px, ≤ 4% scale). The primary CTA doesn't move or grow on hover: only its glow strengthens, and it presses to 97%.
- **Reduced motion:** every entrance has `motion-reduce:animate-none`, and stats show their final values immediately.

### Dashboard motion

The dashboard is used all day, so motion is only feedback and never decoration. Animate something only if the owner sees it a few times a day at most. Nothing animates on page load. Don't add animated icons.

| What | Motion | Where |
| --- | --- | --- |
| Button press | Scales to 97%, 150 ms `ease-out-expo`; transitions name their properties (never `transition-all`) | `Button` base; list rows (`widget-suggestion`) don't scale |
| Tooltips | Wait 400 ms before the first one; once one has shown, neighbours open at once with no zoom (`data-instant`) | `TooltipProvider` defaults |
| Collapsible panels | Height over 200 ms `ease-out-expo` | `CollapsibleContent` |
| Live arrivals | `data-arrived`: fades in and rises 4 px over 200 ms (`animate-arrive`) | New conversation rows and message bubbles, marked by `useArrivals` only when they arrive while the view is open |
| In-place swaps | `data-swapped`: fades in from a 2 px blur over 200 ms (`animate-swap`); key the element on the value | Knowledge source status, regenerated suggested questions (`useChangedSinceMount`) |

- **Stays instant:** switching tabs, selecting a conversation, sending (Ctrl+Enter), the sidebar shortcut, typing. These happen constantly or from the keyboard.
- **Hover:** Tailwind v4's `hover:` only applies on devices that can hover, so taps don't leave hover states stuck.
- **Reduced motion:** arrivals and swaps keep the fade and drop the movement and blur; the press scale and panel height don't animate.

## Components

### shadcn primitives and their marketing variants

| Component            | Variant / prop                       | Look                                                                         | Used for                             |
| -------------------- | ------------------------------------ | ---------------------------------------------------------------------------- | ------------------------------------ |
| `Button`             | `variant="glow"` + `size="cta"`      | White pill, black semibold text, white glow                                  | Primary call to action on dark       |
| `Button`             | `variant="pill"` + `size="nav"`      | Charcoal pill matching the nav height                                        | Sign in                              |
| `Button`             | `variant="pill"` + `size="icon-nav"` | 48 px charcoal disc; turns white while its popup is open (`data-popup-open`) | Mobile menu trigger                  |
| `Badge`              | `variant="pill"`                     | Charcoal outlined pill sized by `--trust-size`                               | Trust statement                      |
| `Avatar`             | `variant="ring"`                     | Charcoal outlined ring with a white inner disc; icons size to the ring       | Trust row avatars                    |
| `NavigationMenuLink` | `variant="pill"`                     | Dimmed label (50% → 75% hover → 100% active), three-dot active marker        | Header and mobile menu links         |
| `SheetContent`       | `overlayClassName`                   | Lets a sheet set its own overlay tint and blur                               | Mobile menu (`bg-ink/60`, 6 px blur) |

### Product variants

| Component                   | Variant / prop                     | Look                                         | Used for                                                                                                               |
| --------------------------- | ---------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `Button` / `buttonVariants` | `variant="link"` + `size="inline"` | Underlined link text with no box (`h-auto`, no padding) | Text actions inside a sentence or beside a label: "Forgot your password?", "Use a different email", "Not you? Log out" |
| `Button`                    | `variant="widget"` + `size="icon-launcher"` (56 px) or `"icon"` | Round, filled with the widget preset; the launcher lifts slightly on hover, still with reduced motion | Widget launcher and send button |
| `Button`                    | `variant="widget-header"` / `"widget-suggestion"` + `size="chip"` / `"widget-quiet"` | Icon button on the tinted header; suggested question as a full-width row (`size="row"`) of the list card under the greeting, with an arrow in the widget color; quiet text action | Inside the widget panel ("Talk to a human") |
| `RadioGroupItem`            | `variant="swatch"`                 | Round `bg-widget` disc with a dot; `ring-widget` with offset when selected | Color preset picker (set `data-widget-color` on each item) |
| `RadioGroupItem`            | `variant="tile"` + `label`         | Picture choice: the children above the label and a radio dot; the selected tile is ringed in `primary` | Widget position |
| `Card`                      | `variant="rows"`                   | No outer padding; rows divided by hairlines | Widget settings sections |
| `SidebarMenuButton`         | `size="nav"` / `"account"`         | 44 px row with a 20 px icon, `primary-soft` when active; 56 px row for a 36 px avatar. Both are 44 px squares in the icon rail | Dashboard sidebar |
| `Button`                    | `size="icon-header"`               | 40 px square with a 20 px icon | Sidebar toggle in the page header |
| `FieldGroup` + `Field`      | `variant="rows"` + `orientation="row"` | Label and hint left, control right once the group is 38 rem wide | Widget settings rows |
| `Bubble`                    | `variant="widget"` / `"widget-reply"` | Filled with the widget preset / `muted`; large radius | Visitor / agent messages inside the widget |
| `InputGroup`                | `variant="composer"`               | A disabled Send button doesn't dim the box | Inbox reply box |
| `Badge`                     | `variant="default"` / `"accent-outline"` / `"secondary"` / `"muted"` | Solid accent; accent outline; grey | Waiting / Human / Agent / Closed |
| `Badge`                     | `variant="success"`                | Soft green pill | A Ready source |
| `Badge`                     | `variant="widget-note"`            | Centered outlined pill that wraps | "Answers only from our knowledge base" in the widget |
| `Alert`                     | `variant="accent"`                 | `primary-soft` fill with an accent hairline | The Waiting notice above the reply box |
| `Bubble`                    | `variant="agent"`                  | Accent border and a faint accent tint | The agent's messages in the inbox thread |
| `Card`                      | `variant="pane"`                   | Fills its column, no padding, a real border (a ring would be clipped by the resizable panel) | Inbox panes |
| `ResizableHandle`           | `variant="gap"`                    | Transparent gap between card panes, with a grip on hover | Inbox |
| `Bubble`                    | `variant="strong"` / `"attachment"` | Primary fill with re-colored links and inline code; image bubble without padding | Owner messages; image attachments |
| `Card`                      | `variant="auth"`                    | Standard card radius, roomy padding, `shadow-card`, one entrance   | The auth form                                                                                                          |
| `Button`                    | `size="form"`                       | 40 px, standard radius                           | Every auth button                                                                                                      |
| `Button`                    | `variant="outline-card"`             | Outline button filled with the card color    | "Continue with Google"                                                                                                 |
| `Input`                     | `variant="form"`                    | 40 px, standard radius                           | Every auth text field                                                                                                  |
| `InputOTP`                  | `size="form"`                        | Separate 40 px high boxes spanning the field width, `rounded-lg` like the buttons | One-time codes |
| `InputGroup`                | `variant="form"`                     | 40 px field with an addon inside its edge    | Password fields with the show / hide button |
| `FieldGroup`                | `variant="auth"`                     | Tighter gaps below 760 px of height          | Every auth form |

The widget variants only make sense inside a `data-widget-color` ancestor.

Links that look like buttons use `cn(buttonVariants(...))` on Next.js `<Link>`: `cva` output is not merged, so without `cn` a base class such as `border-transparent` can override the variant's (`Button` merges through `cn` itself). Base UI composes with the `render` prop, not `asChild`.

Add components with `pnpm dlx shadcn@latest add <name>` from `apps/web`; decline overwrites of existing files, because they carry these variants.

### Brand (`components/brand/`)

Shared by the landing page, the auth layout and the dashboard.

| Component                               | Variant / prop                                              | Look                                                                                                                                         | Used for                                      |
| --------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `BrandMark`                             | `variant="marketing"` + `size="marketing"` (defaults)       | White disc, black glyph, `shadow-nav`, 4% hover scale; 48 px, `clamp(40px, 4.4vw, 46px)` from `tablet`                                       | Landing header                                |
| `BrandMark`                             | `variant="product"` + `size="sm"` (24 px) or `"md"` (32 px) | `bg-primary` disc, `text-primary-foreground` glyph, no shadow or hover scale, focus ring                                                     | Auth form column, dashboard sidebar           |
| `BrandGlyph` + `brandMarkVariants(...)` | —                                                           | The glyph inside a styled `<span>`                                                                                                           | A mark inside a larger link (mark + wordmark) |
| `BackgroundVideo`                       | `mode="always"` (default)                                   | Decorative full-bleed looping video on `bg-ink`                                                                                              | Landing page                                  |
| `BackgroundVideo`                       | `mode="lg-only"`                                            | Same, but the `<video>` mounts only at `lg` (64 rem) and up without reduced motion, so nothing downloads on phones; plain `bg-ink` otherwise | Auth layout panel                             |

`BrandMark` takes `href` (default `/`) and `label` (default "MarshallDesk home") for its link.

### Landing composition (`components/landing/`)

| File              | Role                                                            |
| ----------------- | --------------------------------------------------------------- |
| `content.tsx`     | All landing copy: nav, trust row, headline, subhead, CTA, stats |
| `site-header.tsx` | Brand mark, nav pill, sign in, mobile burger + menu sheet       |
| `hero.tsx`        | Trust row, headline, subhead, CTA                               |
| `trust-row.tsx`   | Avatars and trust pill (also on the auth panel)            |
| `stats.tsx`       | Four counting metrics                                           |

The page also renders `BackgroundVideo` and the header's `BrandMark` from `components/brand/`.

## Auth layout

Sign-in, sign-up, verify email, forgot password, reset password and onboarding share one layout, `app/(auth)/layout.tsx` (the shadcn `login-02` block, adapted).

- **Two columns from `lg` (64 rem):** left, the form column on the product surface (`bg-background` with `bg-dot-matrix`, padding `p-4` / `sm:p-6` / `md:p-10`) holding the form in a `Card variant="auth"` (`max-w-md`); right, the marketing panel (`AuthShowcase`): inset 12 px, `rounded-xl`, `bg-ink` with `BackgroundVideo mode="lg-only"`. Below `lg` the panel is hidden and its video never mounts; with reduced motion it stays black behind its text. No poster.
- **No page scroll:** the layout is exactly one viewport (`h-svh`). Below 760 px of height the spacing tightens; if a window is still too short for the form, only the form area scrolls.
- **Panel content:** bottom left, padding 40 px: `TrustRow` with its own avatars and pill text, a two-line sentence-case Geist Pixel headline and one subline, the same on every auth page. No stats. Copy follows the Honest copy principle.
- **Brand:** product `BrandMark` (`size="md"`) and the "MarshallDesk" wordmark as one link to `/`, top-left (centered below `md`).
- **Form:** centered in the card. Each page renders only its form; links between auth pages use `<Link>` / `router.push`, so the layout and video stay mounted and the video doesn't restart.
- **Form anatomy** (`components/auth/`): `AuthHeading` (centered `text-2xl` semibold title + one muted line), an optional `FormAlert`, `FieldGroup` of `Field`s (every field has a placeholder; passwords use `PasswordInput`, with a show / hide button) (`FieldLabel`, `Input`, `FieldError` or a `FieldDescription` hint), the primary `SubmitButton` (full width; disabled with a `Spinner` while pending), secondary actions as `ghost` buttons, `FieldSeparator` "Or" above "Continue with Google" (`outline-card`, inline four-color "G"), and a centered `FieldDescription` link to the sibling page.
- **Messages:** field errors under the field (`data-invalid` on `Field`; on the control, `aria-invalid` and `aria-describedby` pointing at the `FieldError` id `<input-id>-error`, or at the hint `<input-id>-hint` while there is no error; `describedBy()` in `field-a11y.ts` builds both). Request-level errors and confirmations go in `FormAlert` (`Alert`; errors are `destructive` with `CircleAlert` and `role="alert"`, confirmations `default` with `CircleCheck` and `role="status"`). Copy is one plain sentence; magic-link and password-reset confirmations never reveal whether an account exists.
- **Sign-in banners:** `?error=google` shows "Google sign-in didn't finish. Try again."; any other `?error` value (Better Auth replaces the magic link's with its own code) shows "That sign-in link is invalid or has expired. Request a new one." The code itself is never shown. `?reset=1` confirms a new password.
- **Kept-alive pages:** with `cacheComponents`, an auth page you navigate away from stays mounted, hidden. Forms clear passwords before navigating on success and reset values, errors and notices when hidden (`useResetOnHide`); a form that reads `?email` remounts when it changes. Log out (dashboard and onboarding's "Not you? Log out") loads `/auth/sign-in` as a fresh document (`useSignOut`).
- **One-time codes:** `OtpInput`, shadcn's `InputOTP` (`components/ui/input-otp.tsx`) with two groups of three slots and a separator, digits only (`REGEXP_ONLY_DIGITS`), `autocomplete="one-time-code"`; a pasted code keeps only its digits. Forms bind it with react-hook-form's `Controller`; an error marks every slot `aria-invalid`. "Resend code" counts down 45 s from an end time, so it stays right after the page is hidden.
- **Where the code went:** verify and reset show the address from `?email` in the description; reset's code step adds "Use a different email". Verify links to "Start again" and "Already have an account? Sign in" (sign-up with an existing email lands there too, with no code sent).
- **Password reset is three steps, one per screen:** email (`/auth/forgot-password`), code, then new password (both on `/auth/reset-password?email=`). The code step checks the code without using it up (`checkVerificationOtp`); the accepted code is held in memory only, and a code rejected at the last step returns to the code step. Without `?email`, reset password shows the email step.
- **Onboarding** shows "Signed in as <email>. Not you? Log out" under Continue.
- **Errors:** `app/(auth)/error.tsx` replaces the form with an `Empty` ("This page didn't load", "Try again" calling `retry()`, link back to sign in).
- **Loading:** forms that read the URL stream in under `<Suspense>` with `AuthFormSkeleton`; session checks (`SignedInGate`, `OnboardingGate`) run in async components under `<Suspense>`, never at the layout's top level.

| File (`components/auth/`)                                                                                                 | Role                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `showcase.tsx`                                                                                       | The marketing panel and its copy                                                     |
| `sign-in-form.tsx`                                                                                                        | Password sign-in, magic link, Google; `?error=` and `?reset=1` banners                         |
| `sign-up-form.tsx`                                                                                                        | Name, email, password, Google                                                                  |
| `verify-email-form.tsx`                                                                                                   | Email code, resend with cooldown                                                               |
| `forgot-password-form.tsx` / `reset-password-form.tsx`                                                                    | Request a reset code; then `reset-code-step.tsx` and `new-password-step.tsx`                                                      |
| `onboarding-form.tsx` / `onboarding-gate.tsx`                                                                             | Workspace name; server gate                                                                    |
| `signed-in-gate.tsx`                                                                                                      | Sends a signed-in visitor of a public auth page onward                                         |
| `auth-heading.tsx`, `password-input.tsx`, `form-alert.tsx`, `submit-button.tsx`, `otp-input.tsx`, `google-button.tsx`, `auth-form-skeleton.tsx` | Shared form parts                                                                              |
| `schemas.ts`, `auth-errors.ts`, `use-resend-cooldown.ts`                                                                  | Zod schemas (the workspace name comes from `@marshal-desk/contract`), error copy, resend timer |
| `field-a11y.ts`, `use-reset-on-hide.ts`, `use-sign-out.ts`                                                                | ARIA wiring for field messages, clearing hidden pages, sign-out + full reload                  |

## Dashboard shell

The owner's dashboard (`app/dashboard/`) is the shadcn sidebar layout on the product surface: base-nova with the workspace's accent, light and dark.

- **Theme:** `next-themes` (`components/theme-provider.tsx` in the root layout, `attribute="class"`, default `system`) toggles the `.dark` class, which switches the semantic tokens to their `.dark` values. The choice (Light, Dark, System) lives in the user menu and is saved in `localStorage`; auth pages follow it too. The landing page keeps its fixed dark brand look.

- **Layout** (`app/dashboard/layout.tsx`): `TooltipProvider` → `SidebarProvider` → `AppSidebar collapsible="icon" variant="inset"` + `SidebarInset` (header, then the page). From `md`, the content is a rounded panel (`rounded-xl`, 8 px margin, `shadow-sm`) on the sidebar background; `overflow-clip` rounds its corners without breaking `sticky` children. The session gate (`requireDashboardUser()`) and the `sidebar_state` cookie are read in an async component under `<Suspense>`; the fallback, `DashboardShellSkeleton`, is the static shell.
- **Sidebar:** 16 rem expanded; collapses to a 3.75 rem icon rail on desktop (trigger button or Cmd/Ctrl+B), with the same space left and right of the icons, and becomes an off-canvas sheet below 768 px. The collapsed state is saved in the `sidebar_state` cookie and restored on reload. Nav items show tooltips only in the icon rail.
- **Header of the sidebar:** product `BrandMark` (`size="md"`, links to `/dashboard`) and the "MarshallDesk" wordmark; only the mark stays in the icon rail. The mark, the nav icons and the user's avatar share one center line, expanded or collapsed.
- **Navigation:** Home (`/dashboard`, `HouseIcon`) and Inbox (`/dashboard/inbox`, `InboxIcon`), defined once in `components/dashboard/nav-items.ts`. Home is active only on `/dashboard` exactly; other items also match their sub-paths. Items are 44 px high with 20 px icons (`SidebarMenuButton size="nav"`), 8 px apart. Tapping an item closes the mobile sheet.
- **User menu (footer):** a 36 px avatar (the account's photo when the sign-in provider gives one, else a DiceBear `glass` avatar generated from the name; initials only if the image fails), name and email in `foreground` (the email at 70% opacity); the menu holds a Theme submenu (Light, Dark, System) and "Log out". It stays open while signing out (spinner on the item); a failure shows as a `FormAlert` in the menu and the owner stays put.
- **Page header:** 56 px; sidebar trigger (`Button size="icon-header"`), vertical separator, the active item's title (`text-lg`). On the right: a quiet "Reconnecting…" while the realtime connection is down for more than a second, and a ghost "Turn on notifications" button (icon only on phones) that asks for browser-notification permission only when clicked; it shows "Notifications blocked" with a tooltip when denied and hides when unsupported or once on.
- **Notifications:** a conversation entering Waiting plays a short chime and, while the tab is in the background or the owner isn't on the Inbox, shows a browser notification that opens the conversation. While the tab is in the background, Waiting conversations and new visitor messages add to an unread count in the tab title ("(2) Inbox · MarshallDesk"), cleared when the tab regains focus.
- **Pages:** content padded `p-4` / `lg:p-6`. Empty and placeholder states use `Empty` (`components/ui/empty.tsx`, no border) with an icon `EmptyMedia`, a short title and one honest line about what comes next. Each page runs `requireDashboardUser()` itself in an async component under `<Suspense>`: the layout's gate doesn't stop the page segment from rendering.
- **Errors:** `app/dashboard/error.tsx` renders inside the shell (sidebar and header stay): an `Empty` with "This page didn't load" and "Try again", which resets failed TanStack queries and calls `retry()`. A `useSuspenseQuery` that fails lands here.
- **Not found:** `app/not-found.tsx` covers every unmatched URL: brand link top-left, an `Empty` with "Page not found", "Go to your dashboard" (`default`) and "Back to home" (`outline`).

| File (`components/dashboard/`) | Role                                               |
| ------------------------------ | -------------------------------------------------- |
| `app-sidebar.tsx`              | Sidebar: brand header, navigation, user menu       |
| `accent-provider.tsx`          | Dashboard accent from the widget color             |
| `nav-items.ts`                 | Nav items, active matching, page titles            |
| `nav-main.tsx`                 | Nav links with active state and icon-rail tooltips |
| `nav-user.tsx`                 | Footer user menu and sign-out                      |
| `site-header.tsx`              | Page header inside `SidebarInset`                  |
| `dashboard-shell-skeleton.tsx` | Suspense fallback shaped like the shell            |
| `components/widget-settings/`  | Home: Widget settings (see below)                  |
| `components/inbox/`            | Inbox (see below)                                  |

## Widget settings (Home)

`/dashboard` (the "Home" nav item) is the owner's widget settings page. Its data is real (`dashboard.workspace.get`, `dashboard.settings.*`, `dashboard.domains.*`, `dashboard.avatar.*`), including knowledge sources and suggested questions (`dashboard.suggestedQuestions.*`, in the Messages section under the greeting: a bordered list with a question icon per row, Edit and Regenerate).

- **Style:** plain: Geist titles and copy, a `surface-tint` page behind the cards. Color marks the accent or a status; decoration is kept to the widget preview and the position pictures.
- **Layout:** the title "Widget" with its one-line description and the agent switch card beside it; the setup checklist across the full width; then, once the page itself is 56 rem wide (container query `@4xl/settings`, so the sidebar counts), settings beside a sticky preview (`top-6`). The preview column is always 25 rem, because the widget never grows; the settings column takes the rest, up to a 110 rem page. Narrower, a "Preview" button opens the preview in a bottom `Sheet`, which from `sm` is centered and 28 rem wide.
- **Setup checklist:** "Get your widget live": Add a source, Add an allowed domain, Install the snippet, side by side once the page is wide enough, each with a one-line hint. Each links to its section; done steps get a filled check and a strikethrough, and the next step is highlighted in `primary-soft`. The card disappears once all three are done. The install step is marked done by copying the snippet, for that visit only; it doesn't yet detect the widget loading on a site.
- **Sections** (`SettingsSection`: heading and one line above a `rows` card): Appearance (agent name with counter, avatar with a drop zone and a generated `glass` avatar as fallback, eight accent swatches, position tiles, greeting with counter), Knowledge base (drop zone for PDF, Markdown, TXT; text sources in a `Dialog`; rows show a type tile (PDF, MD or TXT in small mono letters, a text icon for text sources), the title as a `quiet-link` that opens the source viewer (every passage in order; the inbox opens the same dialog from an answer's sources and marks the passages it used), Processing as `secondary` with a spinner, Ready as `success` with a check, Failed as `destructive` with the reason underneath), Allowed domains (normalized, duplicates rejected; localhost "Always allowed"), Install (the snippet one attribute per line in a `CodeBlock` labelled "index.html", with "Copy snippet" announced through `aria-live`). The agent switch card is the first card of the settings column (not the page header) and states On, Off or waiting for a Ready source, with one line on what that means. Every icon-only button has a tooltip naming it (`TooltipButton` in `components/dashboard/`). The snippet carries the workspace's `widgetKey`, and its script URL is `${NEXT_PUBLIC_APP_URL}/widget.js` (`lib/public-env.ts`). Allowed domains say "up to 20" and show the server's errors in the field.
- **Position tiles:** at most 28 rem for the pair; each holds a `PositionPicture`, a 7.5 rem page where the open widget takes most of the room in that corner, in the chosen color, with the page's text on the other side.
- **Code block:** `CodeBlock` highlights with Shiki (`shiki/core`, the HTML grammar and `github-dark-default` only, JavaScript regex engine) on `bg-code`, with line numbers.
- **Saving:** everything autosaves; there is no Save button. Agent name and greeting save 800 ms after typing stops, while valid (an invalid value shows its field error and isn't sent); color, position and the agent switch save at once. `use-autosave.ts` (around the framework-free `autosave-queue.ts`) keeps one request in flight and merges later edits into the next, latest value winning, and updates the `settings.get` cache to what was sent. Pending edits are sent on leaving the page or hiding the tab; closing the tab with anything unsaved asks first. Allowed domains and the avatar (presign, PUT to the bucket, confirm) save as their own requests.
- **Save status:** beside the page title's actions (before Preview and the agent switch), where the eye goes after changing a setting and where it never covers a field: "Saving…" (only for a save slower than 400 ms, then shown at least 600 ms), "Saved" (fades after 3 s), or "Couldn't save" with Retry. Muted text, opacity fades only, `aria-live="polite"`.
- **Preview:** a plain browser frame (dots and the first allowed domain) holding the widget in the chosen corner; the launcher opens and closes the panel. A toggle switches between "New visitor" (greeting and suggested questions) and "After a message" (a sample exchange; the questions are gone). With the agent off, the header shows the workspace name and "A person will reply here", and suggested questions, the sample reply and "Talk to a human" are hidden (PRD).
- **Widget look:** a rounded panel with `shadow-widget`; a flat `bg-widget` header with a tinted agent avatar, the name in Geist Pixel and a dot beside "Replies right away"; a centered note "Answers only from our knowledge base" (agent on); large-radius bubbles; suggested questions as one bordered `rounded-xl` list card aligned with the bubbles, a row per question with an arrow in the widget color; a rounded composer; a flat round launcher.
- **Widget components** (`components/widget/`): presentational, prop-driven (`agentName`, `avatarUrl`, `greeting`, `suggestedQuestions`, `color`, `position`, `agentOn`), and must sit inside `data-widget-color`. The embed iframe (`components/embed/`) reuses them.

## Inbox

`/dashboard/inbox` is the shadcn **Mail** example (removed from shadcn's repo in October 2025; ported from its last version at `shadcn-ui/ui@84bd724d97`, `apps/www/app/(app)/examples/mail/`) rebuilt on base-nova. Its folder nav and account switcher are dropped (the app sidebar navigates); the list, reading pane and reply box became the conversation list, thread and composer, plus a visitor details pane. It runs on real conversations (`dashboard.conversations.*`); the agent appears under its configured name and avatar, the owner under their first name. It updates live over realtime (the workspace room for the list, the open conversation's room for the thread and typing) and resyncs from the server after a reconnect.

- **Frame:** the page fills the area under the 56 px header (`h-[calc(100svh-3.5rem)]`, `md:h-[calc(100svh-4.5rem)]` for the inset panel's 8 px margins) on `surface-tint`, with `contain-inline-size` so its content can't widen the dashboard's `<main>`. Each pane is a `Card variant="pane"` in the normal card color, 12 px apart, with 16 px around (8 px on a phone). Pane headers are `h-16`.
- **Layout by the inbox's own width** (not the viewport's, since the sidebar may be open): under 700 px one column (list → thread with a back button, details in a `Sheet`); 700–1099 px list and thread, details in a `Sheet`; from 1100 px three `Resizable` panes: list 340 px (min 300), thread (min 400), details 300 px (280–400, collapsible from the toolbar). Sizes are pixels (react-resizable-panels v4: numbers are px, strings %); the layout is saved in `localStorage`.
- **Selection** is `?conversation=<id>`, written with the History API. Beside the list, the first conversation opens by default; acting on it pins it in the URL so it stays open when the list re-sorts.
- **List:** headed by an eyebrow ("2 waiting for you" or "Nobody waiting") over "Conversations"; tabs Open (Waiting, Agent, Human), Waiting (with its count), Closed; search over visitor and message text. Waiting sorts first, then newest activity. Rows: avatar, visitor, relative time, sender-prefixed preview or "Visitor is typing…", unread dot, state badge. The selected row is `primary-soft`. The list is a listbox with roving focus (arrows, Home, End).
- **Thread:** visitor messages `muted` on the left; the agent `agent` (accent border and tint) and the owner `strong` on the right, each with its avatar and name; agent and owner text through Streamdown. Consecutive messages from one author within 5 minutes group. System events (Waiting, takeover, close) are centered muted lines, worded for the owner ("Waiting for you to reply", "You took over", "Conversation closed"). Under an agent answer, "Sources" lists the knowledge sources it used as `accent-outline` badges, with "Show excerpts" for the chunks. Decline badges and image attachments come with later milestones. A typing indicator stays still under reduced motion.
- **Actions by state:** Waiting shows the `accent` notice ("{visitor} is waiting for you · Reply to take over") with Take over above the reply box, plus Close in the header; Agent: Take over, Close; Human: Close; Closed: none, and the composer is replaced by a note. Hand back arrives with the agent pipeline (milestone 4). Labels collapse to icons with tooltips in a narrow thread.
- **Composer:** "Reply to {visitor}…"; in Agent it says "Sending takes over from {agent}" (in Waiting the notice says so), and sending is the takeover. Cmd/Ctrl+Enter sends (image attachments come later); a counter appears from 3,600 characters and sending stops above 4,000.
- **Visitor details:** a large generated avatar (DiceBear `glass`, seeded by the visitor's ID, the same one as in the list and thread) over the visitor's name and "Anonymous visitor"; then two eyebrow groups of properties, name left and value right, divided by hairlines: location, local time (ticking) and timezone, language, device, page, referrer; and the conversation's start, state and message count. No tags, assignees or ticket fields.

## Voice

- Short, concrete, second person: "Add one widget to your site."
- Lead with the owner's gain: time back. The agent handles routine questions so the owner doesn't have to sit in the dashboard ("Stop Answering The Same Questions").
- Name what the product does, not adjectives about it.
- Headline: two short lines in title case that fit on one line each.
- Claims trace back to the PRD; landing stats state product facts or PRD targets.

## Assets

- **Logo:** none yet; the brand disc shows a lucide `MessageCircle` glyph (`BrandGlyph`). Replace it in `components/brand/brand-mark.tsx` when a real mark exists.
- **Background video:** hosted externally on CloudFront (URL in `components/brand/background-video.tsx`).
- **Icons:** `lucide-react`, at the size the parent component sets.
