# Supabase setup for IKSU Brännboll

## 1. Create the database tables and policies

In the Supabase project, open **SQL Editor**, create a new query, paste the complete contents of `supabase-migration.sql`, and run it once. It creates the profile, approval, match-result, and audit-log tables, along with row-level security policies and database functions.

If the base migration has already been run, run `cup-flow-migration.sql` as a separate additive migration. It adds cup registrations, generated group schedules, match-linked result review, standings, group advancement settings, and playoff brackets. It does not remove existing users, cups, teams, or results. Run `cup-scoring-migration.sql` after it to enforce no-tie match results and one point per win. Run `admin-controls-migration.sql` last to enable persistent organizer workflows: group drag and drop, withdrawals and team substitutions, match editing, and playoff slot swaps.

After the first administrator has registered and verified their email, run the one-time promotion query at the top of the migration in SQL Editor, replacing the example email with that verified account. Never promote a role from browser code.

## 2. Enable email verification and redirects

In **Authentication → Providers → Email**, enable email confirmation. In **Authentication → URL Configuration**, set the Site URL and add this exact URL to the allowed redirect URLs:

`https://storfot.github.io/iksubrannboll/`

Supabase sends the confirmation and recovery links to that app URL.

## 3. Publish the app files

The app loads the Supabase JavaScript client from jsDelivr and reads the project URL and publishable key from `supabase-auth.js`. The publishable key is intended for browser apps; the SQL migration's RLS policies are what protect data. Never put a `service_role` or secret key in this repository.

Publish `index.html`, `supabase-auth.js`, `cup-data.js`, all SQL migration files, and `iksu-braennboll.svg` together at the repository root. Once both migrations and Auth settings are in place, approved members can apply to a cup and report results for scheduled matches. Cup administrators can approve teams, assign groups, generate round-robin schedules, set times and fields, review or adjust results, calculate standings, and generate playoff brackets. Each win counts for 1 point. Tied match scores are rejected in the result form and by the database. Organizer operations are saved through role-checked Supabase functions, and cup registration/match changes are recorded by the audit triggers. Changing groups rebuilds unplayed group fixtures and clears their times/fields; a replacement team keeps the existing unplayed fixtures and schedule.

## Current scope

The cup application-to-playoff flow is stored in Supabase. Team profiles and membership management, news and attachments, profile images, and the general team directory remain prototype UI and still need database/storage tables before changes to those areas become shared or persistent.
