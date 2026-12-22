# Admin design language (back office)

Owner decision, 2026-11-14: the GoSkillUp admin should look and behave like the company product's back office, but in our brand. This file records that product's visual system as measurements and rules, mapped to our tokens.

**Scope.** The Admin shell and admin screens only: `AdminShell` and everything rendered inside it. The public site and the learner pages keep the Figma look.

**Clean room.** Everything here was read from the product for its measurements and behaviour, then written in our own words. Do not copy the product's code, class strings, copy text, icons, assets, or company and client names. Our colours, font, logo and Thai copy replace theirs.

Source paths below are relative to `D:\product\lms\product_frontend_gitlab`. Line numbers are as read on 2026-11-14.

## 0. Brand swap (applies to everything below)

| Product | Ours (token) |
| --- | --- |
| Primary (periwinkle) | `brand` #1570ef, hover `brand-strong` |
| Primary tint (active rows, icon tiles) | `brand-soft` #eff8ff, `brand-tint` #d1e9ff |
| Light-blue card border | `line` #e1e4ea |
| Inner hairlines (row and section dividers) | `line-subtle` #eceef2 |
| Page background (very light blue) | `canvas` #f5f6f8 |
| Navy headings | `ink` |
| Body text / secondary text / muted | `ink-2` / `ink-3` |
| Table header tint | `subtle` #fafbfc |
| Font: Outfit + Prompt | `font-brand` (Anuphan + Noto Sans Thai); the logo wordmark keeps `font-outfit` |
| Success / danger / warning | our `success-*` / `danger-*` / `warning-*` tokens |

## 1. Shell

- **Page background:** a flat light tint behind everything (`AdminShell.jsx:673`). Ours is `bg-canvas`.
- **Header:** white, full width, a soft shadow instead of a border, 90px tall (`AdminShell.jsx:680`). Wide screens add a 40px breadcrumb bar under it (`:695`).
  - Ours stays 64px (Figma TopBar) with a bottom border.
  - Its contents sit in the same centred container as the page (see §3), so the logo lines up with the sidebar's left edge.
  - Right side, left to right: ดูหน้าผู้เรียน, bell, divider, profile pill.
- **Sidebar placement:**
  - 240px column with 32px between it and the content (`:751`, main `xl:pl-8` `:758`). Ours is 248px (Figma) with `gap-8`.
  - It is sticky under the header and scrolls inside itself (`:752`).
  - It is never flush with the window: the outer container's side padding is 16 / 24 / 32 / 48 / 80px at sm / lg / xl / 2xl (`:719`). Ours is 16 / 24 / 32 / 48px, with the frame capped at 1760px.
- **Sidebar card:**
  - white, radius 16, light border plus `shadow-sm` (`:581`);
  - padding 16px sides and top, 24px bottom.
  - Ours: `rounded-card` (20, Figma), `border-line`, `shadow-elev-xs`, padding 12px sides, 12px top, 16px bottom (our rows already carry 12px of inner padding).
- **Top-level rows:**
  - a flat list (no small section captions);
  - each row is a page or a group;
  - a dashed hairline between rows (`:663`). Ours uses a solid `line-subtle` hairline.
- **Row:**
  - min height 38px, padding 12px × 7px, 10px gap, 18px icon, 15px medium text (`:609`, `:645`). Ours: `min-h-10`, `px-3`, `gap-2.5`, 18px icon, `text-body font-medium`.
  - Active page: filled primary with a soft coloured shadow and white text (`:610`). Ours: `bg-brand text-on-brand` plus the brand-line shadow.
- **Groups:**
  - the header is a button with a chevron-down that rotates 180° when open (`:606–:623`);
  - children are indented, 14px text, and the active child is a tinted row (`:487–:495`);
  - several groups can be open at once, and the group holding the current page opens automatically (`:405–:430`).
  - Ours:
    - children `pl-10`, active child `bg-brand-soft text-brand-strong`;
    - a dot on a closed group that holds the current page;
    - open state remembered per user (owner request).
- **Collapsed rail:**
  - 60px wide, icons only, a tooltip with the name, dividers between groups (`AdminSectionMenu.jsx:124–:172`).
  - Ours: 76px, `title` tooltips, and a group links to its first page.
- **Below the desktop breakpoint:** a menu button opens the full tree in a left drawer, 280px wide (`AdminShell.jsx:724–:745`). Ours uses the `Drawer` (size sm) with the same list.
- **Accessibility (ours, per WAI-ARIA APG Disclosure):** group headers are `button`s with `aria-expanded` and `aria-controls`; Enter and Space toggle them; the current page has `aria-current="page"`.

## 2. Page header

- The title is 30px semibold with tight tracking on desktop, scaling 24 → 28 → 30 (`ui/AdminPrimitives.jsx:35`, `ui/AdminHeaderMain.tsx:105–:108`).
  - Ours: `text-h2` (24px) on phones, 28px from `lg`, semibold, `ink`.
- Actions sit on the right of the title row and wrap under it on phones. Buttons are 42px tall: secondary outline, then the primary last (`AdminHeaderMain.tsx:116–:150`).
- Breadcrumb: wide screens show it in the bar under the header; narrower screens show it above the title (`AdminShell.jsx:569`, `:695`). Ours: the `breadcrumb` slot above the title.
- **No description line under the title.** That is an owner rule here (no subtitles), even though the product allows one.

## 3. Content container

- One centred frame, max 1760px, with the side padding from §1. Content runs from the sidebar to the right edge (`AdminShell.jsx:719`).
- Ours: frame `max-w-[1760px]`, with the main column capped at 1120px for line length.
- Vertical rhythm: 24px above the content, 40–48px at the bottom (`:758`). Ours: `py-6`, with `gap-5` between page blocks.

## 4. Cards and panels

- Radius 20, light border, white (`ui/AdminList.jsx:20`, `ui/AdminPrimitives.jsx:66`).
  - List cards have no shadow; content cards get a very soft wide shadow.
  - Ours: `rounded-card border-line bg-surface`, with `shadow-elev-xs` at most.
- Card header: 16px semibold title, padding 16–20px, a hairline under it, an optional action on the right (`AdminPrimitives.jsx:68–:78`).
  - The product also has a primary-gradient header variant. **Not used here** (no gradients).
- Card body padding 16px on phones, 20px from `sm` (`:79`).
- Form section card (`ui/AdminForm.jsx:15–:25`):
  - the header row has a 34px tinted icon tile and a 17px semibold title;
  - the body sits under a hairline with padding 20–24px and 20px gaps between fields.

## 5. Filter bar

- The filters sit **inside the list card**, at the top: padding 16px (20px from `sm`), items wrap with 12px gaps, and a hairline separates them from the table (`AdminList.jsx:21–:22`). This is a toolbar card, not a separate floating card.
- Search: a 42px field with a leading icon (`AdminList.jsx:382`).
  - **Owner override:** single-line inputs are pill-shaped, like the Google button (our `--radius-field: 9999px`).
- Filter selects are 38px, 13px text, a chevron on the right (`AdminPrimitives.jsx:27`). The product also has a pill select at 44px (`:29`).
  - Ours: pill, `h-10` (40px), with a `label:` prefix inside the pill (Figma).
- The total count ("1–20 จาก 441 รายการ") goes in the footer beside the pager, not in the toolbar (`AdminPrimitives.jsx:92–:94`).
- "ล้างตัวกรอง" (clear filters) is a ghost button at the end of the toolbar, disabled when nothing is set.

## 6. Tables

- Text is 14px (13px in dense tables) and table-fixed (`AdminList.jsx:134`).
- Header row:
  - tinted background, 13px semibold muted text, 10px vertical padding, 16px horizontal padding, 20px at the outer edges (`:137–:140`);
  - **sticky** inside the table scroller, with its divider drawn as a shadow (`AdminPrimitives.jsx:281–:283`).
- Rows:
  - a hairline on top, 12px vertical padding (about 52–56px tall with one line);
  - a very faint hover tint, **no zebra** (`AdminList.jsx:160–:162`);
  - a clickable row has a focus ring and opens the detail.
- Row actions: 36px square outline icon buttons, or a "⋯" menu button for more than two actions (`AdminList.jsx:217–:230`, `:244–:320`). Ours: the `DataTable` `rowMenu`.
- Bulk selection (`AdminPrimitives.jsx:226–:270`):
  - a bar attached to the top of the table (top corners rounded, no bottom border);
  - a neutral tint when idle, the primary tint when rows are selected;
  - a primary count chip with an inline × to clear;
  - 34px action buttons, with a danger variant.
- Phones: rows become cards with a label/value list (`AdminList.jsx:192`).
- States inside the table body:
  - skeleton bars in the first rows while loading (`:148–:151`);
  - a centred muted line for empty (`:59`);
  - an error line with a retry button (`:50–:53`).

## 7. Pagination

- Footer under a hairline: "start–end of total" in 13px muted text on the left, then the rows-per-page picker and the page buttons on the right (`AdminPrimitives.jsx:327–:380`).
- Page buttons are 36px outline, with radius 12 in the product. Ours: the `Pagination` component.

## 8. Forms

- Label above the field: 14px semibold `ink`, red `*` for required plus a screen-reader "required" (`AdminForm.jsx:35–:40`).
- Fields 42px; textarea radius 12 (`AdminPrimitives.jsx:15–:17`).
  - **Owner override:** single-line inputs and selects are pills; multi-line fields keep `--radius-field-multi` (20).
- Two-column grid from `md` with 20px gaps (`AdminForm.jsx:50`).
- Switch rows sit in a tinted box: the title on the left, the switch on the right, with hairlines between rows (`:56–:65`).
- Segmented choices: a tinted track with a raised selected tile (`:101`). Card choices: a 2–4 column grid of bordered tiles, each with an icon tile (`:131–:152`).
- Actions sit at the end of the form under a hairline, right-aligned: secondary first, primary last (`AdminPrimitives.jsx:55–:60`).
  - Long forms keep a **sticky action bar** at the bottom of the viewport. Ours already does this in the editors (TemplateEditor, QuestionnaireBuilder).
- Leaving with unsaved changes asks first (`certificate/CertificateTemplateEditor.jsx:343–:430`). Ours: `UnsavedChangesGuard`.

## 9. Buttons, switches, pills

- Buttons are 42px with radius 12 and 14px text (`ui/adminButtonClasses.js:4–:5`):
  - **primary:** filled, with a soft coloured shadow;
  - **secondary:** outline on white;
  - **danger:** red outline;
  - **icon buttons:** 32–36px square;
  - **bulk buttons:** 34px.
  - Ours: `Button` `md` (40px), keeping our radius, variants primary / secondary / ghost / danger.
- Switch: 36 × 20 track with a 16px knob; **on is green**, with the state word beside it (`ui/AdminSwitch.jsx:17–:22`). Ours: `Switch` (keep brand blue unless the PM decides otherwise).
- Status pills (`AdminPrimitives.jsx:308–:316`, `AdminList.jsx:29–:38`):
  - full pill, 11–12px semibold, a soft background plus a 1px ring of the same hue;
  - tones: success / primary / muted / danger / warning;
  - an icon is optional.
  - Ours: `StatusPill` (tone + icon).

## 10. Empty, loading and error states

- **Loading:** skeleton rows in the table and a skeleton header (`ui/AdminTableSkeleton.tsx`). A whole page that failed to load becomes a card with a message and a retry button (`AdminList.jsx:63–:80`).
- **Empty / no results:** one centred muted line inside the table card, with no illustration (`AdminList.jsx:59`).
  - Ours keeps the four-state rule (loading / empty / no results / error) from `ui-design-rules.md`, using `DataTable`'s states.

## 11. Modals and drawers

- Modal:
  - max width 560px, radius 20, a header row under a hairline with an 18px semibold title;
  - a tinted footer under a hairline;
  - the backdrop is navy at about 45% (`AdminPrimitives.jsx:538–:613`).
- Confirm dialog:
  - an icon tile beside a 17px title;
  - a short message;
  - a **facts box**: a tinted list of label/value pairs such as "template: …" or "courses: 3";
  - an optional note, then the actions (`:646–:692`).
  - Ours: `ConfirmDialog` / `Modal` (add the facts list where a decision needs context).
- Drawer (menu): 280px from the left, under the header.

## 12. Type and spacing scale

- **Type:** 30 / 24 page title · 18 modal title · 17 section and confirm title · 16 card title · 15 nav rows · 14 body, labels, buttons · 13 table header, footer and filters · 12 pills and small headings · 11 status pills.
  - Ours: `text-h2` (24) / 28px, `text-h3` 20, `text-body-lg` 16, `text-body` 14, `text-body-sm` 13, `text-caption` 12.
- **Spacing:** a 4px grid. Common values are 8, 10, 12, 16, 20, 24 and 32. Card padding 16–20; section padding 20–24; 20px gaps between form fields; 12px gaps in toolbars; 32px between the sidebar and the content.

## Owner overrides and deliberate differences

1. **Pill inputs:** single-line inputs and selects are pill-shaped (owner request); the product uses radius 12.
2. **No subtitles or helper lines:** we drop the product's page description and helper text.
3. **No gradients:** the product's gradient card header is not used.
4. **Header height:** we keep 64px (Figma TopBar) and the breadcrumb above the title; the product uses 90px plus a 40px breadcrumb bar.
5. **Section captions:** dropped in favour of the product's flat list of top-level rows. Figma 530:61102 still shows the captions (PM to update Figma).
6. **Remembered nav state:** we remember the open groups per user (owner request); the product does not.
