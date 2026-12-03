# MarshallDesk design system

How MarshallDesk looks and how its UI is built. Tokens live in [`apps/web/app/globals.css`](../apps/web/app/globals.css); components live in [`apps/web/components/ui/`](../apps/web/components/ui/) (shadcn/ui) and [`apps/web/components/landing/`](../apps/web/components/landing/). Product behaviour is in [PRD.md](../PRD.md); technologies and versions are in [TECH-STACK.md](TECH-STACK.md).

## Principles

1. **Build on the primitives.** Next.js, Tailwind CSS v4 and shadcn/ui (Base UI) are the foundation. Every interactive element starts as a shadcn component; when it needs a new look, add a **variant** to that component's `cva` definition in `components/ui/`. Page code passes variants, and uses `className` only for layout (position, spacing, width).
2. **Tokens, never raw values.** Colors, shadows, easing and animations are theme tokens. Components reference token utilities (`bg-pill`, `shadow-glow`), never hex codes. The one exception is Google's four-color "G" in `components/auth/google-button.tsx`, which keeps Google's brand hex fills as their guidelines require.
3. **One composition per screen.** The landing page is a single viewport: header, hero, stats over a video. No cards in the hero (auth forms do sit in a card).
4. **Honest copy.** Every claim on a page must be true of the product as specified in the PRD: no invented customers, logos or metrics. Use [GLOSSARY.md](../GLOSSARY.md) terms; in product UI the agent appears under its configured name, and the label "AI" is not used.
5. **Motion that settles.** Elements arrive once, quickly, and then stay still. Everything respects `prefers-reduced-motion`.

## Surfaces

MarshallDesk has two visual surfaces that share fonts and primitives but not colors.

| Surface       | Where                          | Look                                                                                                                   |
| ------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| **Marketing** | Landing page (`app/page.tsx`)  | Black, full-bleed video, white and charcoal pills, dot-matrix display type, soft white glow on the primary action      |
| **Product**   | Dashboard, widget iframe, auth form column | shadcn `base-nova` neutral theme, light and dark (`next-themes`), semantic tokens; the widget is tinted by the workspace's chosen color preset |

The auth layout joins the two: a product form column beside a marketing panel.

## Typography

| Role                                                                                   | Font | Loaded via | Used for |
| -------------------------------------------------------------------------------------- | ---- | ---------- | -------- |
| MarshallDesk uses the Geist family everywhere, self-hosted through `next/font/google`. |

| Role    | Font                                                      | Loaded in    | Used for                                        |
| ------- | --------------------------------------------------------- | ------------ | ----------------------------------------------- |
| UI      | **Geist** 400 / 500 / 600 (`--font-sans`)                 | Root layout  | All interface text, body copy, buttons, numbers |
| Display | **Geist Pixel** (`--font-display` → `--font-geist-pixel`, defined in `lib/fonts.ts`) | Landing page, auth layout | Marketing headlines and stat glyphs only |
| Code    | **Geist Mono** (`--font-mono`)                            | Root layout  | Code, embed snippets                            |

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

The shadcn semantic tokens (`background`, `foreground`, `primary`, `secondary`, `muted`, `accent`, `destructive`, `border`, `input`, `ring`, `card`, `popover`, `sidebar-*`, `chart-*`) in the `base-nova` neutral palette, with light values in `:root` and dark values in `.dark`. Product UI uses only these.

### Widget color presets

The widget is tinted with one of eight presets the owner picks (PRD): blue, indigo, violet, pink, red, orange, green, slate. Exact values are set when the widget is built; they will be added here as tokens.

## Elevation and effects

| Token                  | Value                                   | Use                                             |
| ---------------------- | --------------------------------------- | ----------------------------------------------- |
| `shadow-nav`           | `0 4px 14px rgb(0 0 0 / 0.16)`          | Brand disc, nav pill, dark pills. Keep it soft. |
| `shadow-sheet`         | `0 20px 60px rgb(0 0 0 / 0.45)`         | Mobile menu sheet                               |
| `shadow-card`          | 1 px contact shadow + wide soft drop    | Auth card                                       |
| `shadow-glow`          | white ring + 22 px and 44 px white blur | Primary CTA at rest                             |
| `shadow-glow-strong`   | stronger version                        | Primary CTA on hover                            |
| `text-shadow-headline` | `0 2px 28px rgb(0 0 0 / 0.4)`           | Headline legibility over bright video frames    |
| `text-shadow-body`     | `0 1px 14px rgb(0 0 0 / 0.35)`          | Subhead legibility                              |

`bg-dot-matrix` is a utility, not a token: a faint 14 px dot grid in `foreground` that fades from the center, behind the auth card.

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

| `Card`                      | `variant="auth"`                    | Standard card radius, roomy padding, `shadow-card`, one entrance   | The auth form                                                                                                          |
| `Button`                    | `size="form"`                       | 40 px, standard radius                           | Every auth button                                                                                                      |
| `Button`                    | `variant="outline-card"`             | Outline button filled with the card color    | "Continue with Google"                                                                                                 |
| `Input`                     | `variant="form"`                    | 40 px, standard radius                           | Every auth text field                                                                                                  |
| `InputOTP`                  | `size="form"`                        | Separate 40 px high boxes spanning the field width, `rounded-lg` like the buttons | One-time codes |
| `InputGroup`                | `variant="form"`                     | 40 px field with an addon inside its edge    | Password fields with the show / hide button |
| `FieldGroup`                | `variant="auth"`                     | Tighter gaps below 760 px of height          | Every auth form |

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

The owner's dashboard (`app/dashboard/`) is the shadcn sidebar layout on the product surface: base-nova neutral, light and dark.

- **Theme:** `next-themes` (`components/theme-provider.tsx` in the root layout, `attribute="class"`, default `system`) toggles the `.dark` class, which switches the semantic tokens to their `.dark` values. The choice (Light, Dark, System) lives in the user menu and is saved in `localStorage`; auth pages follow it too. The landing page keeps its fixed dark brand look.

- **Layout** (`app/dashboard/layout.tsx`): `TooltipProvider` → `SidebarProvider` → `AppSidebar collapsible="icon"` + `SidebarInset` (header, then the page). The session gate (`requireDashboardUser()`) and the `sidebar_state` cookie are read in an async component under `<Suspense>`; the fallback, `DashboardShellSkeleton`, is the static shell.
- **Sidebar:** 16 rem expanded; collapses to a 3 rem icon rail on desktop (trigger button or Cmd/Ctrl+B) and becomes an off-canvas sheet below 768 px. The collapsed state is saved in the `sidebar_state` cookie and restored on reload. Nav items show tooltips only in the icon rail.
- **Header of the sidebar:** product `BrandMark` (`size="sm"`, links to `/dashboard`) and the "MarshallDesk" wordmark; only the mark stays in the icon rail, centered on the nav icons' axis.
- **Navigation:** Home (`/dashboard`, `HouseIcon`) and Inbox (`/dashboard/inbox`, `InboxIcon`), defined once in `components/dashboard/nav-items.ts`. Home is active only on `/dashboard` exactly; other items also match their sub-paths. Tapping an item closes the mobile sheet.
- **User menu (footer):** avatar with initials (up to two from the name, else the email's first letter), name and email in `foreground` (the email at 70% opacity); the menu holds a Theme submenu (Light, Dark, System) and "Log out". It stays open while signing out (spinner on the item); a failure shows as a `FormAlert` in the menu and the owner stays put.
- **Page header:** 48 px; sidebar trigger, vertical separator, the active item's title.
- **Pages:** content padded `p-4` / `lg:p-6`. Empty and placeholder states use `Empty` (`components/ui/empty.tsx`, no border) with an icon `EmptyMedia`, a short title and one honest line about what comes next. Each page runs `requireDashboardUser()` itself in an async component under `<Suspense>`: the layout's gate doesn't stop the page segment from rendering.
- **Errors:** `app/dashboard/error.tsx` renders inside the shell (sidebar and header stay): an `Empty` with "This page didn't load" and "Try again", which resets failed TanStack queries and calls `retry()`. A `useSuspenseQuery` that fails lands here.
- **Not found:** `app/not-found.tsx` covers every unmatched URL: brand link top-left, an `Empty` with "Page not found", "Go to your dashboard" (`default`) and "Back to home" (`outline`).

| File (`components/dashboard/`) | Role                                               |
| ------------------------------ | -------------------------------------------------- |
| `app-sidebar.tsx`              | Sidebar: brand header, navigation, user menu       |
| `nav-items.ts`                 | Nav items, active matching, page titles            |
| `nav-main.tsx`                 | Nav links with active state and icon-rail tooltips |
| `nav-user.tsx`                 | Footer user menu and sign-out                      |
| `site-header.tsx`              | Page header inside `SidebarInset`                  |
| `dashboard-shell-skeleton.tsx` | Suspense fallback shaped like the shell            |
| `workspace-home.tsx`           | Home: workspace name and setup placeholder         |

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
