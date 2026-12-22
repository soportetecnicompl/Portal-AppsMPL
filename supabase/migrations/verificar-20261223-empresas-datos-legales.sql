-- Verificador de 20261223000000_empresas_datos_legales.sql. Solo lectura.
select case when count(*) = 7 then 'OK' else 'FALLA' end as resultado,
       'rrhh_empresas tiene los 7 campos de datos legales y de contacto' as chequeo,
       count(*)::int as obtenido,
       7 as esperado
  from information_schema.columns
 where table_schema = 'public' and table_name = 'rrhh_empresas'
   and column_name in ('direccion','ciudad','telefono','correo','representante_nombre','representante_identidad','representante_cargo');
