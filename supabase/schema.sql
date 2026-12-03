create table if not exists public.works (
    id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
    slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    type text not null check (type in ('roman', 'manga', 'article')),
    title text not null,
    author text not null,
    genre text not null,
    cover text not null,
    description text not null,
    status text not null default 'draft' check (status in ('draft', 'published')),
    created_at timestamptz not null default now()
);

create table if not exists public.chapters (
    id uuid primary key default gen_random_uuid(),
    work_id text not null references public.works(id) on delete cascade,
    title text not null,
    chapter_order integer not null check (chapter_order >= 1),
    storage_path text not null,
    is_published boolean not null default false,
    created_at timestamptz not null default now(),
    unique (work_id, chapter_order)
);

insert into public.works (id, slug, type, title, author, genre, cover, description, status)
values
    ('b1', 'plumes-brulees', 'roman', 'Plumes Brûlées', 'Dr DOOM', 'Poésie',
     '/assets/images/plume.png',
     'Alfred de Musset, Louis Aragon, Albert Camus, Victor Hugo, de grands amoureux de l''amour mais qui ne l''ont jamais connu. Dans leurs écrits, ils présentaient l''amour comme quelque chose de magique entre deux personnes, mais leurs vies...',
     'published'),
    ('b2', 'etrange-sens', 'roman', 'Étrange sens', 'Dr DOOM', 'Poésie',
     '/assets/images/DOOM.png',
     'Les sentiments amoureux sont la réaction que DOOM n''a jamais pu comprendre.',
     'published')
on conflict (id) do nothing;

insert into public.chapters (work_id, title, chapter_order, storage_path, is_published)
values
    ('b1', 'Poème', 1, 'b1/chapter-1.pdf', true),
    ('b2', 'Poème', 1, 'b2/chapter-1.pdf', true)
on conflict (work_id, chapter_order) do update
set title = excluded.title,
    storage_path = excluded.storage_path,
    is_published = excluded.is_published;

create table if not exists public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    username text not null,
    username_lower text not null unique,
    created_at timestamptz not null default now()
);

create table if not exists public.favorites (
    user_id uuid not null references auth.users(id) on delete cascade,
    item_id text not null check (item_id in ('b1', 'b2', 'm1', 'a1')),
    created_at timestamptz not null default now(),
    primary key (user_id, item_id)
);

create table if not exists public.ratings (
    user_id uuid not null references auth.users(id) on delete cascade,
    item_id text not null check (item_id in ('b1', 'b2', 'm1', 'a1')),
    rating smallint not null check (rating between 1 and 5),
    updated_at timestamptz not null default now(),
    primary key (user_id, item_id)
);

create table if not exists public.reading_progress (
    user_id uuid not null references auth.users(id) on delete cascade,
    item_id text not null check (item_id in ('b1', 'b2')),
    chapter_index integer not null check (chapter_index >= 0),
    page_number integer not null check (page_number >= 1),
    updated_at timestamptz not null default now(),
    primary key (user_id, item_id, chapter_index)
);

create table if not exists public.chapter_views (
    user_id uuid not null references auth.users(id) on delete cascade,
    item_id text not null check (item_id in ('b1', 'b2')),
    chapter_index integer not null check (chapter_index >= 0),
    created_at timestamptz not null default now(),
    primary key (user_id, item_id, chapter_index)
);

create table if not exists public.rate_limits (
    key_hash text primary key,
    window_started_at timestamptz not null,
    hits integer not null check (hits > 0)
);

delete from public.favorites where item_id not in (select id from public.works);
delete from public.ratings where item_id not in (select id from public.works);
delete from public.reading_progress where item_id not in (select id from public.works);
delete from public.chapter_views where item_id not in (select id from public.works);

alter table public.favorites drop constraint if exists favorites_item_id_check;
alter table public.favorites drop constraint if exists favorites_item_id_fkey;
alter table public.favorites add constraint favorites_item_id_fkey
    foreign key (item_id) references public.works(id) on delete cascade;
alter table public.ratings drop constraint if exists ratings_item_id_check;
alter table public.ratings drop constraint if exists ratings_item_id_fkey;
alter table public.ratings add constraint ratings_item_id_fkey
    foreign key (item_id) references public.works(id) on delete cascade;
alter table public.reading_progress drop constraint if exists reading_progress_item_id_check;
alter table public.reading_progress drop constraint if exists reading_progress_item_id_fkey;
alter table public.reading_progress add constraint reading_progress_item_id_fkey
    foreign key (item_id) references public.works(id) on delete cascade;
alter table public.chapter_views drop constraint if exists chapter_views_item_id_check;
alter table public.chapter_views drop constraint if exists chapter_views_item_id_fkey;
alter table public.chapter_views add constraint chapter_views_item_id_fkey
    foreign key (item_id) references public.works(id) on delete cascade;

alter table public.works enable row level security;
alter table public.chapters enable row level security;
alter table public.profiles enable row level security;
alter table public.favorites enable row level security;
alter table public.ratings enable row level security;
alter table public.reading_progress enable row level security;
alter table public.chapter_views enable row level security;
alter table public.rate_limits enable row level security;

grant select, insert, update, delete on
    public.profiles,
    public.works,
    public.chapters,
    public.favorites,
    public.ratings,
    public.reading_progress,
    public.chapter_views,
    public.rate_limits
to service_role;

create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    requested_username text;
begin
    requested_username := coalesce(new.raw_user_meta_data->>'username', 'Lecteur');
    insert into public.profiles (id, username, username_lower)
    values (new.id, requested_username, lower(requested_username));
    return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
after insert on auth.users
for each row execute procedure public.handle_new_user_profile();

create or replace function public.consume_rate_limit(
    p_key text,
    p_limit integer,
    p_window_seconds integer
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
    current_hits integer;
begin
    if p_limit < 1 or p_window_seconds < 1 then
        raise exception 'Invalid rate limit parameters';
    end if;

    insert into public.rate_limits (key_hash, window_started_at, hits)
    values (p_key, now(), 1)
    on conflict (key_hash) do update
    set window_started_at = case
            when public.rate_limits.window_started_at <= now() - make_interval(secs => p_window_seconds)
            then now()
            else public.rate_limits.window_started_at
        end,
        hits = case
            when public.rate_limits.window_started_at <= now() - make_interval(secs => p_window_seconds)
            then 1
            else public.rate_limits.hits + 1
        end
    returning hits into current_hits;

    return current_hits <= p_limit;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;

insert into storage.buckets (id, name, public)
values ('muyambili-pdfs', 'muyambili-pdfs', false)
on conflict (id) do update set public = false;
