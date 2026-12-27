begin;

alter table public.news_posts
  add column if not exists storage_attachments jsonb not null default '[]'::jsonb
  check (jsonb_typeof(storage_attachments) = 'array' and octet_length(storage_attachments::text) <= 12000);

create or replace view public.news_feed with (security_invoker = true) as
select id, title, category, body, created_at, storage_attachments,
       attachments <> '[]'::jsonb as has_legacy_attachments
from public.news_posts;
revoke all on public.news_feed from public, anon, authenticated;
grant select on public.news_feed to authenticated;
create index if not exists news_posts_created_id_idx on public.news_posts (created_at desc, id desc);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('news-attachments', 'news-attachments', false, 3000000,
        array['image/png','image/jpeg','image/webp','image/gif','application/pdf'])
on conflict (id) do nothing;

drop policy if exists news_attachment_read on storage.objects;
create policy news_attachment_read on storage.objects for select to authenticated
  using (bucket_id = 'news-attachments' and (select public.is_approved_member()));
drop policy if exists news_attachment_upload on storage.objects;
create policy news_attachment_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'news-attachments' and (select public.has_admin_role())
    and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists news_attachment_cleanup on storage.objects;
create policy news_attachment_cleanup on storage.objects for delete to authenticated
  using (bucket_id = 'news-attachments' and (select public.has_admin_role())
    and (storage.foldername(name))[1] = (select auth.uid())::text);
commit;
