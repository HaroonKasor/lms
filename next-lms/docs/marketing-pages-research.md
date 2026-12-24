# หน้าการตลาดใหม่: research และทิศทางการออกแบบ

Date: 2026-12-22 (updated the same day after the owner's answers).

Status:
- **Features: approved.** The owner picked direction A. B and C were deleted from Figma.
- **Roadmap, reviews, products:** drawn in A's language, waiting for the owner.
- **For organizations: ON HOLD** by the owner. Not designed. There are no org CTAs on the new pages.

Figma file `h3vNvEekJ0IjQSkm6JDAhb`:

| Page | Frame | Where | Link |
|---|---|---|---|
| ฟีเจอร์ (approved, A) | `640:15414` "B14.1 · ฟีเจอร์ — สารบัญความสามารถ" | page **1 · ผู้เรียน**, row `649:15644` (step 20) | https://www.figma.com/design/h3vNvEekJ0IjQSkm6JDAhb/?node-id=640-15414 |
| แผนพัฒนา (draft) | `651:3` + note `651:225` | page **รออนุมัติ** (`645:15644`), section `640:15410` | https://www.figma.com/design/h3vNvEekJ0IjQSkm6JDAhb/?node-id=651-3 |
| รีวิวผู้เรียน: populated | `652:85` | รออนุมัติ | https://www.figma.com/design/h3vNvEekJ0IjQSkm6JDAhb/?node-id=652-85 |
| รีวิวผู้เรียน: loading / 1–2 reviews / none / error | `652:422` / `652:555` / `652:726` / `652:815`, note `652:867` | รออนุมัติ | https://www.figma.com/design/h3vNvEekJ0IjQSkm6JDAhb/?node-id=652-555 |
| ผลิตภัณฑ์ในเครือ (replaces /products) | `654:1514` + note `655:699` | รออนุมัติ | https://www.figma.com/design/h3vNvEekJ0IjQSkm6JDAhb/?node-id=654-1514 |
| Motion notes | features `655:708`, roadmap `655:704`, reviews `655:712`, products `655:716` | รออนุมัติ | https://www.figma.com/design/h3vNvEekJ0IjQSkm6JDAhb/?node-id=640-15410 |

All pages use the existing `Learner/PublicHeader` (200:2199, with no nav tab active, because features is not in the top nav) and `Learner/PublicFooter` (244:7343) instances, the `Learner/Button` set (151:35) and `Icon/arrow-right` (4:364). The closing band is a clone of the landing CTA (406:11958). Colours, spacing and radii are bound to the file's variables, and text uses the file's Anuphan text styles. No new colours or fonts were added.

---

## 1. Web research

These are real product sites. The question for each was what makes the page feel crafted, and what makes it feel templated.

### Features pages
- **Linear, Features**: https://linear.app/features. The page is grouped by workflow stage (intake → plan → build → review), not as a flat grid. Each block is a short headline plus a one-line description. Maturity tags ("Beta", "Coming soon") are used sparingly and honestly. The page has one CTA pair, repeated top and bottom.
- **Notion, Projects**: https://www.notion.com/product/projects. A run of full-width *real* product screenshots is followed by a compact text-only grid ("Catch all the details, big and small") for the small features. That contrast between screenshots and a text grid is the useful part.
- **Stripe, Billing features**: https://stripe.com/billing/features. Showcases come first, then a dense **capability index**: short bulleted lists under small category headings, with asterisks for paid add-ons. It is a reference list rather than a pitch.
- **Mercury**: https://mercury.com/. Small type, short H3 feature titles, one-line support copy and a text link. Section rhythm alternates between text-led and image-led blocks.

**What works:** group features by job or stage, not alphabetically. Use real UI at a readable crop. Put small features in a plain text list instead of giving each one a card. Use one CTA pair. Mark maturity honestly.
**Slop tells to avoid:** a 3×3 grid of identical icon cards; an icon on every row; screenshots replaced by abstract illustrations; a "Powering 50,000 companies" line with no source; hero gradients; everything centred.

### Roadmap pages
- **GitHub public roadmap**: https://github.com/github/roadmap. The stages are Up next / Exploring / Shipped / Paused. Timing is shown only as a quarter, and only for "Up next". The disclaimer says the roadmap "does not represent a commitment, guarantee, obligation or promise to deliver any product or feature."
- **Linear changelog**: https://linear.app/changelog. It is dated, newest first. Small fixes are one line each with a category label. It links "shipped" work to a dated entry.
- **Cal.com**: https://cal.com/roadmap. It redirects to GitHub milestones (https://github.com/calcom/cal.com/milestones), so the roadmap is the issue tracker itself.

**What works:** three or four plain stages; dates only where the team is confident; every "done" item links to proof (a date or a page); a short, honest disclaimer.
**Slop tells to avoid:** progress bars with made-up percentages; a "Q3 2027" date on everything; vote counts or reactions that do not exist; a timeline graphic with glowing dots.

### For teams / organizations pages
- **Cal.com Enterprise**: https://cal.com/enterprise. Admin capabilities are text blocks (SSO, SCIM, RBAC). It has an FAQ and two CTAs (talk to sales / get started), with no prices.
- **Notion for Teams**: https://www.notion.com/teams. Use cases are organised by team, each with real UI and one attributed quote. The page has both a sign-up CTA and a sales CTA.
- **SkillLane for Business (Thai)**: https://www.skilllane.com/business. Thai copy is framed as a people-development partner, with a "ปรึกษาผู้เชี่ยวชาญ" CTA, a client-logo strip, and stats that rendered as "0+" placeholders when fetched. That is a warning about counters that depend on live data.

**What works:** start from what the organisation's admin does (add people as a group, enrol a batch, read reports), show the admin screens, and end with a contact CTA that pre-selects the topic.
**Slop tells to avoid:** logo walls of "customers" we do not have; seat-price tables (GoSkillUp is free); "Book a demo" for a product with no sales team; animated counters.

### Customer stories / reviews
- **Attio customers**: https://attio.com/customers. Credible parts: named companies and specific outcomes. Generic parts: slogan headlines and metrics with no baseline.
- **Coursera course reviews**: https://www.coursera.org/learn/machine-learning/reviews. Average and count, a 5→1 star distribution, filters (stars, most helpful), and per-review name initial, date and stars. It looks like data, not like an ad.

**What works:** the review count and average shown next to the quotes; the course each review belongs to; a date; star distribution; filters by course or stars.
**Slop tells to avoid:** stock headshots; job titles at famous companies; five 5-star quotes with no count; carousels; giant quote marks; "Loved by thousands".

---

## 2. Feature inventory (only what exists in code)

I verified each item against the code. Anything I could not verify is listed under "Not verified" at the end.

| Feature | Evidence in repo |
|---|---|
| Sequential player, resume | `components/player/resume.js`, `lessonOrder.js`, `progressSaver.js` |
| Transcript on every clip + search | `components/player/TranscriptPanel.jsx`, `transcript.js` |
| AI assistant in the lesson, with timestamps | `components/player/AiPanel.jsx`, `chat.js`, `/api/chat` |
| Lesson packages (paged lessons with short quizzes) | `/api/lesson-packages`, `components/player/package`, admin `lesson-packages` |
| E-books: reader with TOC, bookmarks and zoom | `components/books/BookReader.jsx`, strings `สารบัญและบุ๊กมาร์ก` |
| Notes | `components/notes`, `/my-notes`, `/api/notes` |
| Pre-test / post-test | `preTest`/`postTest` across `api/admin/courses/**` |
| Timer, attempt limit, auto-submit on time-up | `components/quiz/strings.js` (`หมดเวลา ระบบกำลังส่งคำตอบ`) |
| Per-question review (per review mode) | quiz result screens, feature-map row "Learner quiz" |
| Questionnaire, which can gate the certificate | `/courses/[id]/questionnaire`, feature-map row "Learner questionnaire" |
| Course + path certificates, PDF download | `components/certificates/CertificateTile.jsx` (PDF), path certificate in `landing/strings.js` |
| Public verify (QR / code), shows study hours | `/api/certificates/verify/[code]/route.js` returns `hours` |
| Training results (scores, total hours) | `components/results`, `/training-results` |
| Learning paths | `/paths`, `/api/paths` |
| Placement assessment (10 questions) | `/assessment`, landing `assessment.steps` |
| AI course finder | `components/landing/AiFinder.jsx`, `/api/course-finder` |
| QR enrolment | `components/qr-enroll`, `/api/enroll/qr` |
| Groups + per-topic permission matrix | `components/admin/groups`, `components/admin/permissions`, `/api/groups` |
| Batch enrolment from a file, checked row by row | `components/admin/enrolment/BatchEnrolment.jsx` |
| Rounds (seats, registration and learning windows, approval) | `components/admin/rounds`, feature-map rows |
| Reports + CSV export | `components/admin/reports/*`, `strings.js` `ส่งออก CSV` |
| Certificate requests (bulk approve/reject with reason) | `admin-dashboard/learn/certificate-request` |
| Question bank | `admin-dashboard/question-bank`, `components/admin/question-bank` |
| Audit log | `admin-dashboard/report/audit-log` |

---

## 3. The three directions (features page only)

> **Decision (2026-12-22):** the owner picked **A**. B and C are kept below as a record only; their frames were deleted. After the pick, two things changed in A:
> - The "ยังไม่มีตอนนี้" row: "แอปมือถือ" became "รองรับมือถือและแท็บเล็ตทุกหน้า · กำลังทำ", and English became "หน้าเว็บภาษาไทยและอังกฤษ · วางแผนไว้ ตอนนี้มีเฉพาะภาษาไทย".
> - The org link "ดูวิธีใช้ในองค์กร" and the CTA band's "ใช้ในองค์กร ติดต่อเรา" button were removed.

Shared rules applied to all three: one blue accent; small type (Body 14, Body Large 16); content in hairline rows instead of bordered cards; no icon per row; no pills; no emoji; no generated or stock images; Thai copy in plain language. Every screenshot is cropped from a real screen frame already in this file (exported PNG of that frame, not a new mock). A one-line caption on each page says that names and numbers inside the screenshots are demo data.

### A · สารบัญความสามารถ (capability index)
Idea: the page works like the About page. Each group is a row with the title on the left; on the right sit one screenshot and a plain list (feature name, then one sentence). The hero has a small "ในหน้านี้" index with the number of items in each group. The page ends with an honest "ยังไม่มีตอนนี้" row (mobile app, English).
Trade-off: it is the fastest to scan and the cheapest to maintain, because adding a feature means adding one row. It matches About exactly. It has the least visual drama of the three, and screenshots are mid-sized.

### B · เดินตามผู้เรียนหนึ่งคน (learner journey)
Idea: the hero's player screenshot bleeds off the right edge. A 5-step strip follows (หาคอร์ส → เรียน → วัดผล → รับใบประกาศ → ให้คนอื่นตรวจสอบ). Each step is a large section that alternates image and text, and step 4 shows the real `Learner/Certificate` component. The page ends with an admin band on `bg/subtle` and one wide batch-enrolment screenshot.
Trade-off: it tells the story best for learners and has the strongest images. It is the longest page, it overlaps the landing section "เรียนกับเราเป็นยังไง", and admin features get only one band.

### C · สองฝั่ง ผู้เรียน / ผู้ดูแล (two audiences)
Idea: the hero has a jump list (ผู้เรียน / ผู้ดูแล) above a full-width player screenshot. The learner section is a 3×2 grid of real screen crops, each with a title and one sentence and no card chrome, followed by a text-only "มีให้ด้วย" list. The admin part sits on the same navy band the landing page already uses (`blue/950`): a feature list next to a large crop of the permission matrix, plus batch-enrolment and report crops.
Trade-off: it serves both audiences most clearly, and the admin side looks like a real tool, which sets up the for-organizations page. It has the most screenshots to keep current, and it puts two coloured bands one after the other (navy, then the blue CTA). A white "ยังไม่มีตอนนี้" row sits between them as a buffer.

**Recommendation: C**, with A's honesty row kept. Of the three, C makes the case to an organisation that GoSkillUp is a real admin tool, and that is the job the features page has to do now that pricing and products are gone. It also gives the for-organizations page a visual base to reuse. If the owner prefers the lowest maintenance, A is the safe choice.

---

## 4. The other pages, as drawn (in A's language)

### แผนพัฒนา (roadmap): `651:3`, draft
Groups follow GitHub's honest-roadmap pattern: **กำลังทำ / วางแผน / เสร็จแล้ว**, plus "อยากให้มีอะไรเพิ่ม", which links to the contact page. No dates. The hero carries a plain-Thai disclaimer: "แผนในหน้านี้อาจเปลี่ยนได้ และไม่ใช่คำสัญญาว่าจะเสร็จเมื่อไร". A Figma note (`651:225`) marks the page **ร่าง · รอเจ้าของยืนยัน**.

| Group | Item | Status |
|---|---|---|
| กำลังทำ | รองรับมือถือและแท็บเล็ตทุกหน้า | **owner-confirmed** (no mobile app; responsive web instead) |
| กำลังทำ | เส้นทางการเรียนรู้เพิ่ม | draft (from About `now.items`) |
| วางแผน | หน้าเว็บภาษาไทยและอังกฤษ | **owner-confirmed**; which group it sits in is still a draft |
| เสร็จแล้ว | หน้าเว็บสาธารณะใหม่ · ใบประกาศตรวจสอบได้ · ผู้ช่วย AI · กลุ่มและสิทธิ์สำหรับผู้ดูแล | draft; each item has a proof link and a real verify-page crop |

"แอปมือถือ" appears nowhere on the new pages.

**Not changed, as instructed:** the About page still says "แอปมือถือ · กำลังออกแบบ". It is in Figma About B13.x `438:13062`, section "ตอนนี้เรากำลังทำอะไร" `438:13242`, and in code at `components/about/strings.js` → `now.items` (`{ title: 'แอปมือถือ', status: 'กำลังออกแบบ' }`).

### สำหรับองค์กร (for organizations): ON HOLD
The owner put this page on hold on 2026-12-22, so it is not designed. The new pages have no org CTAs or links.

Two places still mention organisations, and both sit outside the new pages:
- the shared footer component's prompt "สนใจใช้ระบบนี้ในองค์กร ติดต่อเรา" (`PublicShell` / `PublicFooter` 244:7343);
- the features page group title "สำหรับผู้ดูแลและองค์กร".

The open question from earlier still stands: how does an outside organisation actually use GoSkillUp, given that it looks single-organisation?

### รีวิวผู้เรียน (reviews): `652:85` + 4 states
- **Real course reviews only.** Every review row links to its course. Text in ‹ › in the frames marks a data slot, not copy.
- **Fields used:** `rating`, `comment`, `createdAt`, `reviewer.name`, `reviewer.avatarUrl` (initials fallback), plus the course `id`/`title`. Nothing else, so no headline or job title.
- **Summary:** average, count and star distribution, taken from the API, not invented.
- **States:**
  - populated (`652:85`), with a course filter, star filter, sort and pagination;
  - loading (`652:422`, SkeletonRow ×4);
  - 1–2 reviews (`652:555`, wide rows with no empty grid);
  - none (`652:726`, EmptyState "ยังไม่มีรีวิวจากผู้เรียน" with the action "ดูคอร์สทั้งหมด →");
  - error (`652:815`, Banner Danger "โหลดรีวิวไม่สำเร็จ" + "ลองใหม่").

**Backend contract needed.** No cross-course endpoint exists today. `GET /api/course-reviews` requires `courseId`, and without it the endpoint returns the signed-in user's own completed enrolments. Proposed new public, read-only endpoint:

```
GET /api/course-reviews/public?page=1&pageSize=10&sort=newest|highest|lowest&rating=1..5&courseId=<optional>
200 {
  summary: { average: number, count: number, distribution: {1..5: number}, courseCount: number },
  items: [{ id, rating, comment, createdAt,
            reviewer: { name, avatarUrl },
            course: { id, title } }],
  page, pageSize, total
}
```

Rules for this endpoint:
- **Scope.** Return only `is_public` reviews on published, public courses.
- **Validation.** Validate every parameter with the same limits as the existing route: `pageSize ≤ 50`, `page ≤ 10000`, `rating` 1–5, `courseId` must be a valid id. Bad input gets a 400.
- **Data exposure.** Expose no email, no user id and no headline.
- **Abuse limits.** Rate-limit per IP and cache the summary for a short time.
- **Errors.** Errors use the standard error shape and never return stack traces.

---

## 5. ผลิตภัณฑ์ในเครือ (replaces /products): `654:1514`
The owner wants /products kept as a page about his own products: **GoSkillUp** (https://lms.hatchweb.dev), **hatchweb**, his web studio that builds websites (https://hatchweb.dev), and **WorkCatch**, his work-note web app (https://workcatch.hatchweb.dev). The page sells no source code and shows no prices.

**Layout.** One row per product, in A's language:
- **Left:** the product name and its domain.
- **Right:**
  - a screenshot;
  - a one-line description;
  - 2–4 plain facts in hairline rows;
  - the link "เปิด <domain>" with the external-link icon, which opens in a new tab with `rel="noopener noreferrer"`.
- **Closing band:** a CTA band (sign-up only) and the footer.

**Sources:**
- GoSkillUp's description and facts come from our own landing copy (`components/landing/strings.js`): free courses, QR-verifiable certificates, AI in lessons, and searchable transcripts.
- hatchweb ("ทีมรับทำเว็บไซต์") and WorkCatch ("เว็บสำหรับจดงาน") use the owner's own words. Their facts are ‹slots›.
- A Figma note (`655:699`) says **ชื่อ/คำอธิบาย WorkCatch และ hatchweb รอเจ้าของยืนยัน**.

**Sites unreachable.** On 2026-12-22 all three URLs returned **HTTP 530**, a Cloudflare origin error, on two tries, through both a web fetch and curl. So nothing could be read or cited from these sites.
- hatchweb and WorkCatch show clearly labelled placeholder frames ("ยังเปิดเว็บ … ไม่ได้ · ตรวจเมื่อ 22 ธ.ค. 2569 ได้รหัส HTTP 530").
- GoSkillUp's image is the hero of the design frame B0.1 and is captioned as such.
- When the sites are back, capture real screenshots, read each site and fill the facts from it.

---

## 6. Motion

### What the site already does
- **No motion library** in `package.json`: no framer-motion, motion or gsap.
- **Motion is CSS only, through Tailwind:**
  - `colorTransition` = `transition-colors duration-150 ease-out motion-reduce:transition-none` (`components/ui/cx.js`).
  - Arrow links move on hover: `transition-transform duration-150 group-hover:translate-x-0.5`, with `motion-reduce` off (`landing/parts.jsx`, `StaticSections.jsx`).
  - `globals.css` keyframes: `overlay-in` 150ms, `dialog-in` 180ms (translateY 8px + scale .98), `sheet-in`/`drawer-in` 220ms, `pop-in` 120ms. All are `ease-out`, and every caller adds `motion-reduce:animate-none`.
  - One transform transition at `0.3s cubic-bezier(0.4,0,0.2,1)`.
- **Decision:** add no dependency. Use the same Tailwind/CSS approach plus one small IntersectionObserver hook for scroll reveals.

### Research (tasteful references)
- **Vercel, Web Interface Guidelines**, Animations section: https://vercel.com/design/guidelines.
  - Honour `prefers-reduced-motion`.
  - Prefer CSS, then WAAPI, then JS libraries.
  - Animate only `transform`/`opacity`; never `transition: all`.
  - Animate only when it clarifies cause and effect.
  - Keep animations interruptible.
  - No autoplay.
  - This is the rulebook used here.
- **Stripe Checkout**, Michaël Villar, "Improve the payment experience with animations": https://medium.com/bridge-collection/improve-the-payment-experience-with-animations-3d1b0a9b810e (summary at https://css-tricks.com/improve-payment-experience-animations/). Animation should link an action to its result, not decorate. Its example is a small, specific movement on the exact element that changed.
- **Linear-style reveals**, from a third-party breakdown: https://one-page-orpin.vercel.app/blog/linear. It describes a stagger of about 60–80ms and a 16px rise. **Unofficial; the numbers are not verified against linear.app.** I used smaller values to match our own 8px `dialog-in`.
- **Builder.io's recreation of Linear's hero stagger**: https://www.builder.io/blog/stagger-text-animation-tailwind. Its point is to start elements at `opacity-0` only when the animation will actually run, so they do not flash.
- **Chrome, scroll-driven animation case studies**: https://developer.chrome.com/blog/css-ui-ecommerce-sda. CSS scroll timelines exist, but browser support is uneven, and these case studies recommend an IntersectionObserver fallback. We use IntersectionObserver directly.

### Shared tokens (all four pages)
- **Hover:**
  - 150ms `ease-out`, colour only (the existing `colorTransition`).
  - The arrow moves 2px.
  - The external-link icon moves diagonally (2px, −2px).
- **Reveal:** opacity 0→1 plus translateY 8px→0, 220ms `ease-out`.
- **Large images:** translateY 12px, 300ms `cubic-bezier(0.4,0,0.2,1)`. The image inside its crop also settles from scale 1.02 to 1 over 600ms, inside `overflow:hidden`, so it never leaves its frame.
- **Stagger:** 40ms between items, with at most 6 items staggered (240ms in total). Items after the sixth show together.
- **Trigger:**
  - IntersectionObserver fires when about 15% of the block is visible.
  - It reveals once and then stops observing.
  - The hero animates on load.
- **No-JS / failure:** content is visible by default. The hidden start state applies only after JS has added a `data-reveal` flag to `<html>`. This also stops the "flash, then animate" glitch.
- **Reduced motion:** nothing moves and nothing fades. Content shows instantly (`motion-reduce:` variants). Smooth scrolling becomes an instant jump.
- **Banned:**
  - bounce/overshoot springs;
  - fly-ins from the sides;
  - parallax;
  - autoplay carousels;
  - count-up numbers (they would show wrong numbers for a moment);
  - delays over 300ms;
  - looping pulses;
  - `transition: all`.

### Per page
| Page | What moves | Trigger | Duration / easing | Stagger / distance |
|---|---|---|---|---|
| ฟีเจอร์ (B14.1) | Hero title → lead → button; index rows | load | 220ms ease-out | 60ms (hero), 40ms (index) / 8px |
| | Each group's screenshot crop rises, then the image settles inside its crop | scroll, 15% | 300ms + 600ms settle | 12px, scale 1.02→1 |
| | Feature list items | scroll | 220ms | 40ms, starting 80ms after the image / 8px |
| | "ยังไม่มีตอนนี้" row | scroll | 220ms fade only | none |
| แผนพัฒนา | Hero + index | load | 220ms | as above |
| | **Status marker**: each group's top rule draws from left to right (scaleX 0→1, origin left) | scroll | 300ms (0.4,0,0.2,1) | none |
| | Items in a group | scroll | 220ms | 40ms / 8px |
| | Verify-page crop | scroll | 300ms + settle | 12px |
| | Index links: smooth scroll to the group | click | browser smooth | reduced motion = jump |
| รีวิวผู้เรียน | Distribution bars grow from left to the real share, 5★→1★ | scroll | 300ms | 40ms |
| | Average and count | none | shown instantly, no count-up | |
| | Review rows (first page) | scroll | 220ms | 40ms, max 6 / 8px |
| | Filter, sort or course change | click | chip colour 150ms; the old list dims to 0.5 with `aria-busy`; the new list fades in 150ms without moving | none |
| | Page change | click | no animation; scroll to the list top and move focus to the list heading | |
| | Error banner | state | 150ms fade, no shake | |
| ผลิตภัณฑ์ในเครือ | Hero + index | load | 220ms | as above |
| | Each product's screenshot, then its description and facts | scroll | 300ms, then 220ms | 12px, then 40ms / 8px |
| | Hover on the screenshot or the "เปิด …" link: the image lifts 2px and zooms 1.02 inside its crop; the external icon moves diagonally | hover | 300ms image, 150ms icon | 2px |
| | Placeholder screenshot frames | none | static | |

Figma: these specs sit as motion note frames next to each page (`655:704`, `655:708`, `655:712`, `655:716`). Smart Animate prototypes were not added, because Figma prototypes cannot show scroll-triggered reveals faithfully, so the notes are the spec.

---

## 7. Not verified / caveats
- **Demo data in screenshots.** The screenshots come from Figma design frames that contain demo data (for example "นภัสสร มีสุข", the learner rows, "38 คน"). Each page carries a caption saying so. Before launch, replace them with captures from the running app using a demo account, or keep the caption.
- **CSV vs Excel/PDF.** The page copy follows the code (`ส่งออก CSV`). An older admin Figma frame still shows "ส่งออก Excel / PDF" buttons; the code is the source of truth. "ดาวน์โหลดเป็น PDF" on the features page refers to certificates, which is correct.
- **Not checked against the live app.** I did not open the running app. The product sites returned 530. So the crops reflect Figma frames, not live pixels.
- **Rounds and question bank.** The claims "รอบเรียน … การอนุมัติก่อนเข้าเรียน" and "คลังข้อสอบ → สร้างแบบทดสอบ" rest on `feature-map.md` and folder names, not on a step-by-step run.
- **Other sizes.** Mobile (390px) and 1024px versions of the new pages are not drawn yet. The roadmap now promises full phone and tablet support, so they should be drawn before the build.
- **Motion values.** The durations follow our own existing tokens. The Linear numbers above come from an unofficial source.
