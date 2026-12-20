-- GeoReporte · tabla de reportes, reglas de acceso (RLS) y bucket de fotos.
--
-- Autenticación: Firebase Auth conectado como "Third-Party Auth" en Supabase. Supabase verifica
-- la firma del token de Firebase y rechaza los de otros proyectos. Los tokens de Firebase no traen
-- el claim "role", así que PostgREST y Storage los ejecutan con el rol de Postgres "anon".
-- Por eso el acceso NO depende del rol: lo decide public.firebase_uid(), que solo devuelve un uid
-- si el token es de NUESTRO proyecto Firebase (iss + aud). Sin token válido → null → sin acceso.

-- 1. Identidad del usuario a partir del token verificado ------------------------------------------
create or replace function public.firebase_uid()
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when (select auth.jwt()) ->> 'iss' = 'https://securetoken.google.com/georeporte-cecf6'
     and (select auth.jwt()) ->> 'aud' = 'georeporte-cecf6'
     and coalesce((select auth.jwt()) ->> 'sub', '') <> ''
    then (select auth.jwt()) ->> 'sub'
  end
$$;

comment on function public.firebase_uid() is
  'uid de Firebase del token verificado si pertenece al proyecto georeporte-cecf6; null en otro caso.';

-- 2. Tabla de reportes -----------------------------------------------------------------------------
create sequence public.report_folio_seq start with 415;

create table public.reports (
  id           uuid primary key default gen_random_uuid(),
  folio        text not null unique
               default ('GR-' || lpad(nextval('public.report_folio_seq')::text, 4, '0')),
  owner_id     text not null default public.firebase_uid(),
  category     text not null check (category in ('bache', 'luminaria', 'basural', 'senaletica', 'fuga')),
  title        text not null check (char_length(btrim(title)) between 1 and 80),
  description  text not null default '' check (char_length(description) <= 500),
  status       text not null default 'pendiente' check (status in ('pendiente', 'en_revision', 'resuelto')),
  priority     text check (priority in ('baja', 'media', 'alta')),
  lat          double precision not null check (lat between -90 and 90),
  lng          double precision not null check (lng between -180 and 180),
  accuracy_m   real check (accuracy_m between 0 and 100000),
  address      text not null default '' check (char_length(address) <= 300),
  photo_path   text check (photo_path ~ '^[A-Za-z0-9_-]{1,128}/[0-9a-f-]{36}\.(jpg|png|webp)$'),
  temp_c       real check (temp_c between -90 and 70),
  weather_code smallint check (weather_code between 0 and 99),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

comment on table public.reports is 'Incidencias urbanas reportadas desde la app GeoReporte.';
comment on column public.reports.owner_id is 'uid de Firebase del autor (lo asigna el servidor).';
comment on column public.reports.photo_path is 'Ruta en el bucket report-photos: <uid>/<id-reporte>.<ext>.';
comment on column public.reports.weather_code is 'Código WMO de Open-Meteo al momento del registro.';

create index reports_created_at_idx on public.reports (created_at desc);
create index reports_owner_id_idx on public.reports (owner_id);

-- created_at no puede quedar en el futuro (un reporte offline conserva su hora de captura);
-- updated_at siempre lo pone el servidor.
create or replace function public.reports_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := least(coalesce(new.created_at, now()), now());
  end if;
  new.updated_at := now();
  return new;
end
$$;

create trigger reports_before_write
  before insert or update on public.reports
  for each row execute function public.reports_before_write();

-- 3. Privilegios por columna: el cliente nunca fija folio, autor, estado inicial ni updated_at ---
revoke all on public.reports from anon, authenticated;
grant select, delete on public.reports to anon, authenticated;
grant insert (id, category, title, description, priority, lat, lng, accuracy_m, address,
              photo_path, temp_c, weather_code, created_at)
  on public.reports to anon, authenticated;
grant update (category, title, description, status, priority, address, photo_path, temp_c, weather_code)
  on public.reports to anon, authenticated;
grant usage on sequence public.report_folio_seq to anon, authenticated;

-- 4. Reglas de acceso (RLS) ------------------------------------------------------------------------
alter table public.reports enable row level security;

create policy "Usuarios de GeoReporte ven todos los reportes"
  on public.reports for select to anon, authenticated
  using ((select public.firebase_uid()) is not null);

create policy "Cada usuario crea reportes a su nombre"
  on public.reports for insert to anon, authenticated
  with check (owner_id = (select public.firebase_uid()));

create policy "Cada usuario edita solo sus reportes"
  on public.reports for update to anon, authenticated
  using (owner_id = (select public.firebase_uid()))
  with check (owner_id = (select public.firebase_uid()));

create policy "Cada usuario borra solo sus reportes"
  on public.reports for delete to anon, authenticated
  using (owner_id = (select public.firebase_uid()));

-- 5. Fotos: bucket privado (se leen con URL firmada) ------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('report-photos', 'report-photos', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "GeoReporte: usuarios ven las fotos"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'report-photos' and (select public.firebase_uid()) is not null);

create policy "GeoReporte: subir fotos en la carpeta propia"
  on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'report-photos'
              and (storage.foldername(name))[1] = (select public.firebase_uid()));

create policy "GeoReporte: reemplazar fotos propias"
  on storage.objects for update to anon, authenticated
  using (bucket_id = 'report-photos'
         and (storage.foldername(name))[1] = (select public.firebase_uid()))
  with check (bucket_id = 'report-photos'
              and (storage.foldername(name))[1] = (select public.firebase_uid()));

create policy "GeoReporte: borrar fotos propias"
  on storage.objects for delete to anon, authenticated
  using (bucket_id = 'report-photos'
         and (storage.foldername(name))[1] = (select public.firebase_uid()));
