# Tasker

Tasker is a separate RPportal task workspace. It uses the same Supabase Auth project and the same RPTask data as RPportal; it does not maintain a second task database.

## Sign in

Sign in with the same email and password used in RPportal. The existing RPportal profile, task row-level security policies, and moderator scope are applied when Tasker reads or edits tasks.

## Views and actions

- Board and list views using the RPTask statuses: To do, In progress, and Completed.
- Create and edit task title, description, status, priority, and due date.
- Progress comments and Backblaze B2 attachments, stored using the existing RPTask tables and file paths.
- Realtime refresh from the RPTask tables.
- Create expiring or revocable read-only share pages for selected tasks.

## Public share pages

A share URL uses a random token. Only a SHA-256 hash is stored in `public.rp_task_shares`. The `rp-task-shares` Edge Function returns only the selected tasks and their progress history. It does not grant direct anonymous access to `rp_tasks` or `rp_task_progress_updates`. Shared attachments are served through short-lived B2 signed URLs after the share token and attachment path are checked.

## Configuration

Vercel environment variables:

- `VITE_SUPABASE_URL` — the RPportal Supabase project URL.
- `VITE_SUPABASE_PUBLISHABLE_KEY` — the RPportal Supabase publishable key (not a service-role key).

No service-role or Backblaze credentials are placed in this frontend repository. Supabase server credentials and B2 secrets remain in Supabase Edge Function secrets.

## Local development

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```
