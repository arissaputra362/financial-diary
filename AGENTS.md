<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

---

# Financial Diary — Agent Guide

This document is the single source of truth for all AI coding agents (Antigravity, Claude, Codex, Copilot, Cursor) working on this project. Read it fully before writing any code.

## 1. Project Overview

**Financial Diary** is a mobile-first, responsive web application for families, students, and laypeople to track income, expenses, and savings targets. The app uses Google Gemini AI to read receipt photos/screenshots and extract transaction data, and provides conversational AI financial advice.

**Target users:** Non-technical family members. The UI must be intuitive for people with no accounting background.

Full product requirements (archived): `docs/archive/requirements-2026-09-30.md` · Canonical PRD: `docs/PRD.md`

## 2. Tech Stack

| Layer | Technology | Notes |
|---|---|---|
| Framework | **Next.js 16** (App Router) | Use `app/` directory only. No Pages Router. |
| Language | **TypeScript** | Strict mode. No `any`. |
| Styling | **Tailwind CSS v4** | Using `@import "tailwindcss"` in `globals.css`. No `tailwind.config.js`. |
| Package manager | **Bun** | Use `bun add`, not `npm install` or `yarn add`. |
| Database | **PostgreSQL on Neon.tech** | Serverless Postgres. Schema in `prisma/schema.prisma` (see `docs/erd/erd-database-schema.md`). |
| ORM | **Prisma 7.10** + `@prisma/adapter-neon` | Driver-adapter mode; `prisma.config.ts`; migrations via `prisma migrate` (direct URL). See `docs/adr/ADR-001-prisma-neon-adapter.md`. |
| Auth | **Custom `jose` JWT + DB session** | Invite-only. JWT claims `{sub, sid, token_version, iat, exp}` (no `role`); sliding session; session row revocable. See `docs/adr/ADR-002-auth-jwt-session.md`. |
| AI / OCR | **Google Gemini API** (`@google/genai`) | `gemini-3.5-flash-lite` via `GEMINI_MODEL`; structured output, fail-closed. Free tier. Used for receipt OCR and financial advice. |
| Storage | **Vercel Blob** (`@vercel/blob`) | Receipt images, ≤4MB, server-proxied. See `docs/adr/ADR-008-receipt-storage-blob.md`. |
| Deployment | **Vercel** (free tier) | Deploy from `main` branch. See `docs/adr/ADR-007-free-tier-deployment.md`. |

## 3. Project Structure

```
financial-planner-project/
├── app/                    # Next.js App Router pages and layouts
│   ├── (auth)/             # Auth routes: /login, /signup, /waiting-for-approval
│   ├── (dashboard)/        # Protected routes: /home, /budget, /transactions, /family, /profile
│   ├── api/                # API Route Handlers
│   │   ├── auth/           # Auth endpoints
│   │   ├── transactions/   # CRUD + soft delete endpoints
│   │   ├── goals/          # Savings goal endpoints
│   │   ├── budget/         # Household budget endpoints
│   │   ├── ocr/            # Gemini OCR endpoints
│   │   └── advisor/        # Gemini advisor endpoints
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx            # Landing/redirect page
├── components/             # Shared React components
│   ├── ui/                 # Base UI primitives (Button, Card, Input, etc.)
│   ├── layout/             # Navbar, Sidebar, Shell
│   ├── dashboard/          # Home/dashboard-specific components
│   ├── transactions/       # Transaction form, OCR upload, list
│   └── goals/              # Savings goal cards and progress
├── lib/                    # Shared utilities
│   ├── server/             # Server-only code (never imported by client components)
│   │   ├── services/       # Business rules, soft delete, idempotency, audit events
│   │   ├── repositories/   # Prisma access; MUST receive householdId scope
│   │   └── errors.ts       # Typed errors + HTTP mapping
│   ├── db.ts               # Prisma client (Neon adapter)
│   ├── gemini.ts           # Gemini API client wrapper
│   └── utils.ts            # General helpers (cn, formatCurrency, etc.)
├── prisma/
│   └── schema.prisma       # Prisma schema (all tables) + raw SQL appendix in migrations
├── hooks/                  # Custom React hooks
├── types/                  # Shared TypeScript types (DTO camelCase)
├── docs/                    # Document Driven Development docs
│   ├── PRD.md               # Canonical product requirements (PM-owned)
│   ├── spec/                # Feature specs (PM-owned): feat-*.md
│   ├── dev-plan/            # Dev plans (dev-owned, living documents)
│   ├── adr/                 # Architecture decision records (ADR-001..008)
│   ├── qa/                  # QA verification reports (QA-owned)
│   ├── erd/                 # ERD + flowcharts
│   ├── design/              # Design system + wireframes + mockup
│   ├── templates/           # DDD document templates
│   └── archive/             # Superseded docs (requirements-2026-09-30.md)
├── public/
├── AGENTS.md               # This file
├── CLAUDE.md               # Claude routing file
└── package.json
```

**Route structure note:** The tree above is partly historical. The current app has no `(dashboard)` route group; signed-in routes live directly in `app/home/`, `app/budget/`, `app/transactions/`, `app/family/`, `app/profile/`, and `app/gold/`.

Tickets and agent communication live OUTSIDE the repo (not living documentation):
- `../tickets/` — task tickets (T-001..T-008), work orders (WO-*), and the control document `TASK-PLAN.md`. Work-order detail, operational.
- `../agent-comms/` — notices, minutes, delegation prompts between agents.

Only PRD, Spec, and Dev Plan are living documentation inside the repo.
Control/status documents (TASK-PLAN, tickets) live outside; see `../tickets/TASK-PLAN.md`.

## 4. Design System

> **2026-11-11:** the blue-white-green table below is historical. The product owner approved the FinDiary green redesign; the active visual system is `docs/revamp/docs/DESIGN_SYSTEM.md` plus the semantic tokens in `app/globals.css`. Everything in this guide about product behavior, money rules, auth, permissions, and feature parity still applies.

The UI follows a **Bento Box dashboard** style with the PM-approved blue-white-green tokens from `docs/design/01-design-system-tokens.md` (2026-10-20):

| Token | Value | Usage |
|---|---|---|
| **Font** | Plus Jakarta Sans (single family) | Friendly, readable. Money uses `tabular-nums`; no second family. |
| **Canvas** | `#F1F5FA` | App page background. |
| **Card surface** | `#FFFFFF` | Default card and sheet surface. |
| **Structural navy** | `#14273F` | Floating nav, Finny panel, Dompet Bersama card, toast. |
| **Brand blue** | `#1D4F87` | Money context, chart bars, selected emphasis, Dompet Pribadi card. |
| **Blue tint / wash** | `#DCEBFA` / `#EFF4FA` | Bersama accents and light wells. |
| **Brand green** | `#166534` | Primary actions, money in, target progress, wallet chip. |
| **Mint well** | `#DCFCE7` | Savings target surface and success blocks. |
| **Text** | `#17304F` / `#46597A` / `#5C7191` / `#5C6C86` | Primary, secondary, muted helper, placeholder. |
| **Borders** | card `#D8E2EE`, input `#C9D6E4`, divider `#EAEEF4` | Hairlines and form boundaries. |
| **Status** | amber text `#8A5A00` on `#FDF3D7`; danger `#B91C1C` on `#FDECEC` | Warnings and errors only, never decoration. |
| **Radius: cards** | `rounded-3xl` | Bento cards, sheets, modals. |
| **Radius: buttons** | `rounded-full` | Pill-shaped controls. |
| **Radius: inputs** | `rounded-2xl` | Form fields. |

Use the token pairs measured in design 01 for WCAG AA. Retired warm peach/lavender/coral/violet-fuchsia colors must not be reintroduced. Wallet cards use the generic ATM treatment from `docs/design/06-wallets.md` with no card numbers, expiry, CVV, real bank logos, or bank-integration claims.

**Antislop dials:** ENERGY 2 / RHYTHM 2 / MOTION 1.

Full design specs: `docs/design/01-design-system-tokens.md`
Wireframes: `docs/design/02-bento-dashboard-wireframes.md`
OCR flow: `docs/design/03-transaction-and-ocr-flow.md`
Auth flow: `docs/design/04-auth-and-household-admin.md`
AI advisor: `docs/design/05-ai-advisor-panel.md`
Wallets: `docs/design/06-wallets.md`

## 5. Core Feature Rules

### Soft Delete
- **Never** use `DELETE` in the database for user data (transactions, savings targets).
- Every deletable table has a `deleted_at TIMESTAMPTZ` column (null = active).
- All queries must filter `WHERE deleted_at IS NULL` by default.
- Provide a 5-second undo toast after a user deletes an item. Undo is a client-triggered restore call — the server commits the soft delete immediately (no deferred commit).

### Signup & Invite Auth
- Signup without an invite is allowed ONLY to create a NEW household (the signer becomes its Owner). Joining an EXISTING household requires an owner-issued invite plus owner approval (amended 2026-09-30; supersedes "public registration disabled").
- After signing up via invite link, accounts are in `PENDING` state until the owner approves.
- Show a friendly "Waiting Room" screen for pending accounts.

### Gemini OCR Flow
- User uploads/snaps an image (receipt, transfer proof, invoice).
- Send to `POST /api/ocr/receipts` which calls Gemini Vision API.
- Return extracted fields: `amount`, `date`, `merchant`, `category` (with confidence).
- **Always show a review form** before saving. Never auto-save without user confirmation.

### Data Format
- All monetary amounts stored as exact PostgreSQL `NUMERIC(18,2)` rupiah values; no binary floating-point storage. Inputs accept up to two decimal digits and display with Indonesian grouping (`3.000,12`).
- Currency: IDR (Indonesian Rupiah) as the default.
- Dates stored as `TIMESTAMPTZ` in UTC.

## 6. Code Conventions

- **Server Components by default.** Add `"use client"` only when strictly needed (event handlers, hooks, browser APIs).
- **No `any`.** Use `unknown` with type guards, or define proper types in `types/`.
- **`cn()` for class merging.** Use `clsx` + `tailwind-merge` via `lib/utils.ts`.
- **Colocation.** Keep component-specific types, hooks, and helpers in the same folder as the component.
- **API Routes return typed responses.** Define response types in `types/api.ts`.
- **Environment variables** accessed only via `lib/env.ts` (validated with Zod). Never import `process.env` directly in components.

### 6.1 Standard Page Structure and Navigation

Use this section as the default when adding or reshaping a signed-in page. Match the existing route and component patterns before inventing a new layout.

#### Route and shared shell

- Put route entry points in `app/<route>/page.tsx` (for example `app/home/page.tsx`, `app/transactions/page.tsx`, and `app/gold/page.tsx`). This project currently uses direct route folders for signed-in pages; do not assume there is an `app/(dashboard)/` group.
- Keep route entry points focused on route concerns: parse and validate search parameters, load server data when appropriate, and render the page inside `AppShell`.
- Signed-in pages use `components/layout/AppShell.tsx`. It owns the responsive app navigation: floating navigation on desktop and bottom navigation on mobile. Do not add a second global navbar inside a page.
- Keep page-specific views and their helpers in the matching domain folder, such as `components/transactions/`, `components/dashboard/`, `components/gold/`, or `components/family/`.

#### Page heading

- Use `components/layout/PageHeader.tsx` for the primary page heading. Keep the usual hierarchy: optional back action, eyebrow, title with icon, optional short description, and page actions.
- Put a contextual back action in `PageHeader.beforeTitle`. The established mobile pattern is a lightweight link-style control with `ArrowLeft` and a clear destination label, as used by `components/gold/GoldPageView.tsx` and `components/family/FamilyView.tsx`.
- Put the main action in `PageHeader.actions`, normally using the shared `Button` primitive. On narrow screens, keep the action aligned to the right when the design calls for a title/action row; use the existing flex classes rather than a second custom header.
- A back control must name a concrete destination. Do not use `router.back()` where the page can be opened directly or its URL was changed with `router.replace()`.
- When a page has a nested view such as a report, use an explicit return action. Preserve the originating month and useful filters when returning if the user expects to resume the previous list.

#### Page body and responsive layout

- Start the page body with a simple vertical rhythm (`space-y-5` or `space-y-6`) and group related content into purposeful cards. Use `components/ui/Card.tsx` for standard card surfaces and existing design tokens for colors, borders, and radii.
- Build mobile layouts first. Keep controls at least 44px tall, avoid horizontal overflow, and account for the mobile bottom navigation by leaving the shared shell's bottom padding intact.
- Use a two-column card layout only when both items remain readable on a phone. Allow headings and action rows to wrap, and keep money values tabular and readable at narrow widths.
- Use a `role="tablist"` only for peer views that behave like tabs. Do not put a subordinate destination such as a full report into the main page tabs; link to it from the relevant summary card and provide a clear return control.

#### State, URL, and data flow

- Server Components are the default. Move interactive state into a page view component marked `"use client"` only when it needs hooks, event handlers, or browser APIs.
- Keep URL state for views, selected periods, and shareable filters when the page already follows that convention. Parse and validate it in the route entry point; use one URL writer in the client view so actions do not silently drop other active parameters.
- Keep data loading and mutations in the page/domain view or a colocated hook. Render loading, error, empty, and populated states; never replace a failed request with realistic-looking zero values.
- Render monetary totals from server DTOs or explicit server aggregates. Do not sum a partially paginated transaction list to represent a page total.
- Reuse the existing primitives in `components/ui/` and shared layout components. Add a new shared primitive only when multiple pages need the same behavior.

#### Reference implementations

- Shared signed-in shell and page heading: `components/layout/AppShell.tsx`, `components/layout/PageHeader.tsx`.
- Dashboard composition: `components/dashboard/DashboardView.tsx`.
- Activity list, filters, and nested monthly report flow: `components/transactions/ActivityView.tsx`.
- Back-link placement and mobile style: `components/gold/GoldPageView.tsx`, `components/family/FamilyView.tsx`.

## 7. Antislop Rules (Mandatory)

All UI work MUST pass the antislop Delivery Gate before being committed. Key rules:

- **No fake interactive elements.** Every button, link, and form must have real behavior or be removed.
- **No fabricated data.** No fake statistics, fake testimonials, placeholder numbers that look real.
- **WCAG AA contrast** required on all text (4.5:1 normal, 3:1 large).
- **Keyboard navigable.** Tab/Enter/Escape must work on all interactive elements.
- **Pointer cursor on desktop hover.** All enabled `button` and `[role="button"]` controls must show `cursor: pointer` (enforced globally via `@layer base` in `app/globals.css`); `disabled` or `aria-disabled="true"` controls must not show pointer affordance.
- **All 3 states required** for every data view: empty state, loading state, error state.
- **No em dash (`—`) in UI text.** Use comma, colon, or parentheses instead.
- **No generic CTAs.** "Get Started", "Learn More", "Try Now" are forbidden. Use specific action labels.
- **No AI buzzwords.** "AI Powered", "Seamless", "Revolutionary", "Next Generation" are forbidden.
- **No dead navbar links.** Every nav item must point to a real, existing page.
- **Bento grid must be purposeful.** Card sizes must reflect content hierarchy, not be a mosaic default.

Full antislop rules (core): `C:\Users\Aris\.gemini\config\plugins\antislop\skills\antislop\SKILL.md`
UI-specific rules: `C:\Users\Aris\.gemini\config\plugins\antislop\skills\antislop-ui\SKILL.md`

<!-- antislop:start -->
## antislop
For UI, copy, people, mobile layout, or code comments work, read the antislop core and then the skill for the task:
- UI / visual: `C:\Users\Aris\.gemini\config\plugins\antislop\skills\antislop-ui\SKILL.md`
- Copy & text: `C:\Users\Aris\.gemini\config\plugins\antislop\skills\antislop-copywriting\SKILL.md`
- People: `C:\Users\Aris\.gemini\config\plugins\antislop\skills\antislop-human\SKILL.md`
- Mobile / responsive: `C:\Users\Aris\.gemini\config\plugins\antislop\skills\antislop-layoutmobile\SKILL.md`
- Code comments: `C:\Users\Aris\.gemini\config\plugins\antislop\skills\antislop-code\SKILL.md`
Before starting UI work, antislop applies: DURING the work (Mode 1), not after.
<!-- antislop:end -->

## 8. Environment Variables

Required in `.env.local` (never commit this file):

```env
# Gemini API
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_MODEL_FALLBACKS=gemini-3.1-flash-lite

# Neon.tech PostgreSQL
DATABASE_URL=

# Auth (custom jose JWT + DB session)
AUTH_SECRET=

# Vercel Blob (receipt storage)
BLOB_READ_WRITE_TOKEN=
```

### Local Development with PostgreSQL

Untuk testing lokal dengan PostgreSQL lokal (bukan Neon cloud), lihat `docs/dev-setup-local.md`.

Quick start:
```bash
createdb financial_planner_test
cp .env.example .env.local
# Edit .env.local dengan DATABASE_URL lokal
bunx prisma migrate deploy
bun dev
```

**Catatan:**
- `lib/db.ts` memilih adapter dari `DATABASE_URL`: host `*.neon.tech` → `@prisma/adapter-neon`; selain itu (PostgreSQL lokal/self-hosted) → `@prisma/adapter-pg`. Karena itu `bun dev` bisa jalan di Neon maupun PostgreSQL lokal tanpa ganti file.
- `lib/server/testing/integration-db.ts` selalu memakai `@prisma/adapter-pg` untuk integration test (`bun run test:integration`).

## 9. Sprint Tickets

Tickets live OUTSIDE the repo at `../tickets/` (work-order detail, not living documentation, A-34):
- Task tickets: `../tickets/04-T-001-architecture-contracts.md` … `../tickets/11-T-008-qa-release.md`
- Work orders: `../tickets/WO-001-*.md` … `../tickets/WO-006-*.md`
- Legacy (archived): `../tickets/01-ui-ux-design.md` … `../tickets/03-backend-dev.md`

Status source of truth: `../tickets/TASK-PLAN.md` § Task Register (and § Work Order Register) — control document, lives outside the repo (A-34).

### 9.1 Document Driven Development (DDD)

Every feature follows the DDD workflow before any code is written:

- **Spec + approved Dev Plan required.** No implementation starts without a feature Spec (`docs/spec/feat-*.md`) and a Dev Plan approved by the PM.
- **Dev Plan is a living document.** The Progress Log and Keputusan Teknis (technical decisions) tables must be updated every coding session.
- **Behavior deviations update the Spec first.** If implementation must differ from the Spec, update the Spec (and get PM approval) before changing code.
- **QA verifies against Spec AC.** Acceptance criteria in the Spec are the QA test basis.
- **Keep E2E regression in sync.** Whenever a feature is added or a user-facing flow/selector changes, update `e2e/full-regression.spec.ts` (or the matching `e2e/*.spec.ts`) in the same session and verify with `bun run test:regression` before shipping.
- **Design docs are designer-owned.** `docs/design/` is maintained by the UI/UX Designer. UI features require design sign-off before Dev Plan approval, and UI implementation must follow the approved design docs.
- **PM records release approval in the Dev Plan.** A feature is not released until the PM signs off in the Dev Plan.
- **Tickets and the control document TASK-PLAN.md live outside the repo** at `../tickets/` (A-34); only PRD, Spec, and Dev Plan are living documentation inside the repo.

## 10. Do Not

- Do NOT use the Pages Router (`pages/` directory).
- Do NOT use `npm` or `yarn`. Use `bun`.
- Do NOT commit `.env.local` or any secrets.
- Do NOT use `DELETE` SQL for user data (use soft delete).
- Do NOT auto-save transactions from OCR without user review.
- Do NOT create placeholder content that looks real (fake numbers, names, avatars).
- Do NOT ship UI without running the app and checking all interactive elements.
- Do NOT run `UPDATE`/`DELETE`/DDL on a shared or dev database without a `WHERE` scoped to your own QA data (a known `household_id`/`user_id`). Check `DATABASE_URL` and the active database first; never change another household's rows.

## FinDiary Revamp Documentation

The redesign package is isolated under `docs/revamp/`. Do not move its files into or replace existing `docs/`, `.agent/`, `.agents/`, or `.claude/` content. Before redesign work, read `docs/revamp/AGENTS.md`, `docs/revamp/README.md`, `docs/revamp/.agent/MASTER_REVAMP_INSTRUCTIONS.md`, and `docs/revamp/PROMPT.md`.

Phase 0 is read-only discovery and audit. Do not begin Phase 0 until the product owner explicitly approves it. After approval, create the eight deliverables listed in `docs/revamp/docs/audit/README.md` under `docs/revamp/docs/audit/`; do not change application source code during Phase 0. The known feature list is not exhaustive. Preserve existing behavior and follow the redesign package's design, data-integrity, responsive, accessibility, and QA documents.

After Phase 0, stop and present the discovery inventory and implementation plan for product-owner review. Do not start Phase 1 or any redesign implementation without separate explicit approval. Existing project instructions above remain in force. If the redesign's visual direction differs from the established design system, document the discrepancy and obtain a product decision before changing it.

### Product-owner visual direction update (2026-11-11)

The product owner approved a total redesign and directed that the previous visual design standard not constrain the new direction. This resolves the design-system decision referenced above; do not request approval merely to replace the old palette or visual system. Existing product behavior, money/data rules, authentication, permissions, privacy, and feature parity remain protected. Phase 0 is complete in docs/revamp/docs/audit/; Phase 1 still requires separate explicit approval.
