-- GeoReporte · correcciones de la revisión de seguridad.
--
-- 1. Folio: lo asigna un trigger SECURITY DEFINER solo para peticiones con sesión válida.
--    Antes el DEFAULT nextval() se evaluaba antes de RLS, así que cualquiera con la clave
--    publicable podía consumir la secuencia; y lpad(…, 4) recortaba a partir de GR-10000,
--    provocando choques de folio. Ahora el formato crece (GR-10000) y anon/authenticated
--    ya no tienen ningún privilegio sobre la secuencia.
-- 2. photo_path debe apuntar a la carpeta del autor y al id del propio reporte.

alter table public.reports alter column folio drop default;

revoke all on sequence public.report_folio_seq from public, anon, authenticated;

create or replace function public.reports_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  n bigint;
begin
  if tg_op = 'INSERT' then
    if new.folio is null then
      -- El cliente no puede fijar el folio (sin privilegio de columna): solo llega aquí una
      -- petición de la API, que debe traer un token válido de nuestro proyecto Firebase.
      if public.firebase_uid() is null then
        raise exception 'Se requiere una sesión válida' using errcode = '42501';
      end if;
      n := nextval('public.report_folio_seq');
      new.folio := 'GR-' || lpad(n::text, greatest(4, length(n::text)), '0');
    end if;
    new.created_at := least(coalesce(new.created_at, now()), now());
  end if;
  new.updated_at := now();
  return new;
end
$$;

revoke all on function public.reports_before_write() from public, anon, authenticated;

drop policy "Cada usuario crea reportes a su nombre" on public.reports;
create policy "Cada usuario crea reportes a su nombre"
  on public.reports for insert to anon, authenticated
  with check (
    owner_id = (select public.firebase_uid())
    and (photo_path is null
         or (split_part(photo_path, '/', 1) = owner_id
             and split_part(photo_path, '/', 2) in (id::text || '.jpg', id::text || '.png', id::text || '.webp')))
  );

drop policy "Cada usuario edita solo sus reportes" on public.reports;
create policy "Cada usuario edita solo sus reportes"
  on public.reports for update to anon, authenticated
  using (owner_id = (select public.firebase_uid()))
  with check (
    owner_id = (select public.firebase_uid())
    and (photo_path is null
         or (split_part(photo_path, '/', 1) = owner_id
             and split_part(photo_path, '/', 2) in (id::text || '.jpg', id::text || '.png', id::text || '.webp')))
  );
