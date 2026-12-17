# A guest email world is a configuration, and email content is written once

Every guest email (confirmation, modification, payment link, cancellation, partial cancellation, refund, reminder, thank-you, invoice, credit note) is rendered in the **world** of the host's site template, so the email looks like the site the guest booked on. Eight templates × ten emails would be eighty layouts; we keep them two independent axes instead.

- **Content** (`lib/email/content.ts`) describes each email once, as world-agnostic blocks: title, recap, host message, facts, button, text, plus a preheader and an optional stamp. No colour, no font, no world name.
- **A world** (`lib/email/worlds/<world>.ts`) is a configuration declared with `defineWorld`: the host colour rules as **data** (OKLCH bounds and an optional sRGB mix, each naming the site CSS variable it mirrors), a palette, and only the **slots** that differ from the base world (`lib/email/world.ts`): header rows, footer row, content cells, eyebrow, title, section, recap styles (overridable key by key), facts, message, button. Whatever a world needs that the base cannot express becomes a new slot of the base world, never an `if (world === …)` in the builder.
- **The builder** (`lib/email/build.ts`) renders content × world and never names a world. `renderGuestEmail(kind, data)` is pure and returns `{ subject, html, text }`; subjects still come only from `guestSubject` (`lib/email-kinds.ts`), because the Resend bounce webhook classifies refused emails by subject.
- **The registry** is typed `Record<TemplateName, EmailWorld>`: adding a site template without its email world fails `tsc`, so the pre-commit hook. An unknown key falls back to the Plaque, as on the site.
- **One truth for colours.** Template defaults live in `lib/site-templates.ts` (`SITE_TEMPLATES`), read by the site and the emails. A unit test parses each template stylesheet and fails, naming the world, colour and CSS variable, if an email rule drifts from the site's `min(l)` / `max(l)` / `min(c)` / `color-mix`.

Deliverability outranks look (decided after La Poste refused a confirmation as spam, LPN007_510): system font stacks only, no web font or external resource, tables with inline styles, at most one image (the host logo, Linge and Classique only, https only), one button, a clean text version derived from the HTML (`htmlToText`, unchanged; no orphan « : », so a label next to a decorative cell is a `th`), under 100 KB. Unit tests check every kind × every world.

Host emails (new booking alerts, bounce alerts, password reset) keep the older admin layout for now; they are not part of the site the guest saw.

## Considered options

- **One HTML template per email and world** (or a template engine like MJML / React Email): eighty files to keep in step, and a design change touches all of them. Rejected.
- **Restyle by CSS classes in a `<style>` block**: Gmail and Outlook strip or ignore much of it; inline styles are the only reliable carrier. Rejected.
- **Recompute colours in each email from the site CSS at runtime**: emails cannot run `oklch(from …)`; colours are precomputed to hex on the server, and the drift test keeps both definitions equal.
