# natynext.com

The NATY client site and team dashboard. Next.js 16 (App Router, Cache Components), no CSS framework: tokens in `src/app/globals.css` follow `../DESIGN.md`.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # contact-form validation tests
npm run build
```

Without a `.env.local`, everything still runs locally on **sample data held in memory** (labelled "Sample data" in the dashboard), and `/dashboard` accepts any password in `next dev` only. Production refuses to sign in until `DASHBOARD_PASSWORD` is set.

## Connect Supabase

1. Copy `.env.example` to `.env.local` and fill in `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `DASHBOARD_PASSWORD`. Set the same three in the hosting provider.
2. Run `supabase/migrations/001_dashboard.sql` once in the Supabase SQL editor. It adds an inquiry `stage`, an `invoices` table, and loosens two old constraints so the dashboard can add projects and members.
3. Image uploads use the existing Storage buckets `project-previews` and `member-photos` (public read).

The anon key is no longer used: every read and write goes through the server routes in `src/app/api`.

## Pages

| Route | What |
|---|---|
| `/` | Homepage from the FigCraft design (`../natynext-home.figcraft`, page "Homepage") |
| `/works` | Every project, labelled by what it really is |
| `/contact` | Project form → `contact_submissions` (Inquiries in the dashboard). `?plan=basic|interactive|scale|custom` preselects the budget |
| `/dashboard` | Overview (month calendar), Inquiries, Projects, Members, Invoices, Agent |

## Agent (client acquisition)

`Dashboard → Agent` is the front end of the NATY acquisition agent, which runs as its own server (the `natyAGENT` Express backend, with its own Supabase project and Gemini/Geoapify/Tavily keys). The site and the agent stay independent: if the agent is down, only the Agent section says so.

- **Connect it:** set `AGENT_API_URL` (the agent's address) and `AGENT_API_KEY` (its `INTERNAL_API_KEY`) in `.env.local` and on the host. Both are server-only.
- **How calls flow:** the browser calls `/api/agent/...` on this site; `src/app/api/agent/[...path]/route.ts` checks the dashboard session, allows only the agent routes listed in `src/lib/agent.ts`, and forwards them with the key. A rejected key comes back as a setup error, never as a sign-out.
- **Views:** Overview (what needs attention, last 30 days), Leads (research, score with evidence, website audit, sources), Campaigns (targets, lead search), Outreach (edit → approve → send), Activity (every agent run).
- **Human approval:** approving never sends. Sending is a second, separate click with a confirmation, and automatic e-mail only exists when the agent server turns it on. The team password has no names, so approvals ask for the person's name (remembered in that browser) and the agent records it.
- Map data shows "© OpenStreetMap contributors" and "Powered by Geoapify" on every lead from Geoapify, as their terms require.

## Notes

- **Hero showcase** (`src/components/showcase/`): a silver laptop in CSS 3D that opens on scroll while the Kopi Senja example site builds on its screen; a phone slides in with the mobile version. Desktop screens at least 680px tall pin it over 300vh and scroll drives it; phones and short screens play it once by time; reduced motion shows it finished. The screens are HTML laid out at 1000px (phone 300px) and scaled to fit.
- **Invoice PDF** (`src/components/invoice/InvoiceDocument.tsx`, `src/lib/invoice.ts`) is the client template from the old repo's `invoice-dashboard` branch. One addition since: a schedule stage can be tagged PAID (green), next to THIS INVOICE and UPCOMING. Change the dashboard form freely; leave these two alone unless the template itself changes.
- **Traffic** is not connected: no analytics provider has been chosen. The overview ships the "traffic not connected" state; visit bars per day come once a provider is picked.
- Public pages cache projects and members for an hour; saving in the dashboard refreshes them.
