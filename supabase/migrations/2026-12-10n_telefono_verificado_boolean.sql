-- La columna estaba como TEXTO (una trampa): se pasa a booleano de verdad.
alter table public.profiles
  alter column telefono_verificado drop default;

alter table public.profiles
  alter column telefono_verificado type boolean
  using (lower(coalesce(telefono_verificado::text, '')) in ('true', 't', '1', 'si', 'sí', 'yes', 'verificado'));

alter table public.profiles
  alter column telefono_verificado set default false;

update public.profiles set telefono_verificado = false where telefono_verificado is null;

select count(*) as perfiles,
       count(*) filter (where telefono_verificado) as con_tel,
       count(*) filter (where correo_verificado_en is not null) as con_correo
  from public.profiles;
