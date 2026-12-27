# Supabase setup for IKSU Brännboll

## 1. Create the database tables and policies

In the Supabase project, open **SQL Editor**, create a new query, paste the complete contents of `supabase-migration.sql`, and run it once. It creates the profile, approval, match-result, and audit-log tables, along with row-level security policies and database functions.

If the base migration has already been run, run `cup-flow-migration.sql` as a separate additive migration. It adds cup registrations, generated group schedules, match-linked result review, standings, group advancement settings, and playoff brackets. It does not remove existing users, cups, teams, or results. Run `cup-scoring-migration.sql` after it to enforce no-tie match results and one point per win. Run `admin-controls-migration.sql` next to enable persistent organizer workflows: group drag and drop, withdrawals and team substitutions, match editing, and playoff slot swaps. Then run `team-relations-migration.sql` to add durable player-to-team memberships, team applications, team profiles, role-checked approval functions, the 13-player limit, and audit entries.

After the first administrator has registered and verified their email, run the one-time promotion query at the top of the migration in SQL Editor, replacing the example email with that verified account. Never promote a role from browser code.

## 2. Enable email verification and redirects

In **Authentication → Providers → Email**, enable email confirmation. In **Authentication → URL Configuration**, set the Site URL and add this exact URL to the allowed redirect URLs:

`https://storfot.github.io/iksubrannboll/`

Supabase sends the confirmation and recovery links to that app URL.

## 3. Publish the app files

The app loads the bundled Supabase JavaScript client (version 2.121.0, MIT license) from `vendor/` and reads the project URL and publishable key from `supabase-auth.js`. The publishable key is intended for browser apps; the SQL migration's RLS policies are what protect data. Never put a `service_role` or secret key in this repository.

Publish the repository root with its HTML, JavaScript, CSS, SVG and `vendor/` files, preserving the directory structure. Once the migrations and Auth settings are in place, approved members can apply to a cup, request team membership, and report results for scheduled matches. Team administrators can edit their own team's details and approve membership requests; a user submitting a team application becomes its administrator after approval. The database enforces one active team per player and a maximum of 13 approved players per team. Cup administrators can approve teams, assign groups, generate round-robin schedules, set times and fields, review or adjust results, calculate standings, and generate playoff brackets. Each win counts for 1 point. Tied match scores are rejected in the result form and by the database. Organizer operations are saved through role-checked Supabase functions, and cup and team changes are recorded by the audit triggers. Changing groups rebuilds unplayed group fixtures and clears their times/fields; a replacement team keeps the existing unplayed fixtures and schedule.

## Connected administration and media

Apply `audit-connections.sql` after the cup flow, team relations, roster, cup creation and direct-result migrations. The migration links player reports to participating teams, requires a team ID for player-facing cup registration, and adds contact details, account administration, news and profile photos. Older organizer-created registrations and result reports remain available.

Open **Arrangör → Godkännanden** to review pending accounts and team applications. **Behörigheter** is for approved super administrators. An invitation is valid for seven days and tied to the verified email address. Use **Öppna mejlutkast** to send it from your email client. Assign a team administrator to a team after their membership is approved.

**Cuphistorik** lists cups marked complete. **Cupinformation** and **Kontakt** show the selected cup’s saved details. You can add a missing contact email under **Arrangörsadmin**. Match times use Europe/Stockholm.

News, uploaded attachments and profile photos are shared through Supabase. Each post accepts up to 3 MB of JPG, PNG, WebP, GIF or PDF attachments. Earlier example articles were part of the prototype and are not imported as real news.

## Team choice at signup

Apply `signup-teams.sql` after the team relations migration and before deploying the new signup form. The anonymous signup dropdown exposes only the names and IDs of non-archived teams with an approved administrator and fewer than 13 players. Email confirmation and account approval are both required before forwarding the choice. Existing teams receive a pending membership in the app. New teams follow the organizer review process and the creator gets team-specific administration on approval. If the selection is no longer available, the player can choose again under Min profil.

## Before opening registration

- Apply `news-storage.sql` after `audit-connections.sql`. New attachments go to the private `news-attachments` bucket. Earlier attachments remain available on demand.
- Configure [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) and set the Auth email rate limit to cover the expected burst of signups and password resets. Check the provider's sending quota and domain verification. Test delivery and link redirects with real test mailboxes before opening signup.
- Rehearse signup, email verification, account approval, team approval, schedule changes and result reporting with separate player, team administrator and organizer accounts. Organizers can select several verified accounts under Godkännanden.
- Plan for up to 25 teams per cup and up to 13 approved players per team. For 300 participants in one cup, 25 teams need an average of 12 players. Check that the actual roster and available fields fit the schedule.
