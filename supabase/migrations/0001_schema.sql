-- Esquema inicial: documentos, fragmentos (chunks) con embeddings, y allowlist de acceso.

create extension if not exists vector;
create extension if not exists pgcrypto; -- gen_random_uuid()

create table if not exists documents (
  id uuid primary key default gen_random_uuid(),
  source_filename text not null,
  course text,
  subject text,
  year text,            -- '4to' | '5to'
  professor text,
  topic text,
  class_date date,
  created_at timestamptz not null default now()
);

create table if not exists chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references documents(id) on delete cascade,
  chunk_index int not null,
  chunk_text text not null,
  token_count int,
  embedding vector(1024),  -- debe coincidir con la dimensión del modelo Voyage usado en la ingesta
  created_at timestamptz not null default now(),
  unique (document_id, chunk_index)
);

create index if not exists chunks_embedding_hnsw_idx
  on chunks using hnsw (embedding vector_cosine_ops);

create table if not exists allowed_emails (
  email text primary key,
  added_at timestamptz not null default now(),
  note text
);

-- RPC de búsqueda por similitud, usada desde la Edge Function.
create or replace function match_chunks(
  query_embedding vector(1024),
  match_count int default 10,
  filter_course text default null,
  filter_year text default null
)
returns table (
  chunk_id uuid,
  document_id uuid,
  chunk_text text,
  similarity float,
  course text,
  subject text,
  year text,
  professor text,
  topic text,
  source_filename text
)
language sql stable
as $$
  select
    c.id as chunk_id,
    c.document_id,
    c.chunk_text,
    1 - (c.embedding <=> query_embedding) as similarity,
    d.course,
    d.subject,
    d.year,
    d.professor,
    d.topic,
    d.source_filename
  from chunks c
  join documents d on d.id = c.document_id
  where (filter_course is null or d.course = filter_course)
    and (filter_year is null or d.year = filter_year)
  order by c.embedding <=> query_embedding
  limit match_count;
$$;

-- RLS: estas tablas solo se leen/escriben desde la Edge Function con la service role key,
-- nunca directamente desde el cliente con la anon key.
alter table documents enable row level security;
alter table chunks enable row level security;
alter table allowed_emails enable row level security;
-- Sin políticas para "anon"/"authenticated": por defecto, RLS sin políticas deniega todo acceso
-- a esos roles. Solo la service role (usada server-side) puede leer/escribir estas tablas.
