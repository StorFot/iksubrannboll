# Supabase setup for IKSU Brännboll

## 1. Create the database tables and policies

In the Supabase project, open **SQL Editor**, create a new query, paste the complete contents of `supabase-migration.sql`, and run it once. It creates the profile, approval, match-result, and audit-log tables, along with row-level security policies and database functions.

After the first administrator has registered and verified their email, run the one-time promotion query at the top of the migration in SQL Editor, replacing the example email with that verified account. Never promote a role from browser code.

## 2. Enable email verification and redirects

In **Authentication → Providers → Email**, enable email confirmation. In **Authentication → URL Configuration**, set the Site URL and add this exact URL to the allowed redirect URLs:

`https://storfot.github.io/iksubrannboll/`

Supabase sends the confirmation and recovery links to that app URL.

## 3. Publish the app files

The app loads the Supabase JavaScript client from jsDelivr and reads the project URL and publishable key from `supabase-auth.js`. The publishable key is intended for browser apps; the SQL migration's RLS policies are what protect data. Never put a `service_role` or secret key in this repository.

Publish `index.html`, `supabase-auth.js`, `supabase-migration.sql`, and `iksu-braennboll.svg` together at the repository root. Once the migration and Auth settings are in place, users can verify accounts, request password recovery, and wait for an administrator's approval. Administrators can approve accounts, review submitted result reports, adjust scores with a reason, and view the append-only audit log.

## Current scope

The match-result report and adjustment workflow is stored in Supabase. The rest of the cup, schedule, team, news, and file-upload screens are still prototype UI and need to be connected to database/storage tables before their changes become shared or persistent.
