-- Only lets clients run named queries. A client sends a name and a JSON object
-- with values instead of SQL:
--
--   orders_by_day {"p_from": "2026-12-01", "p_to": "2026-12-24"}
--
-- Quack calls named_query before each query and runs the text it returns:
--
--   FROM orders_by_day(p_from := '2026-12-01', p_to := '2026-12-24')
--
-- Values are always quoted, so they can't add SQL. Quack refuses the query when
-- the result is NULL: for an unknown name or parameter, or for anything else.

CREATE TABLE named_queries AS
  SELECT function_name AS name, parameters
  FROM duckdb_functions()
  WHERE function_type = 'table_macro' AND NOT internal AND NOT starts_with(function_name, '_');

CREATE MACRO named_query(sid, request) AS (
  SELECT 'FROM ' || q.name || '(' || coalesce((
      SELECT string_agg(key || ' := ' || coalesce('''' || replace(json_extract_string(r.params, key), '''', '''''') || '''', 'NULL'), ', ')
      FROM unnest(json_keys(r.params)) k(key)), '') || ')'
  FROM (
    SELECT regexp_extract(request, '^([a-z_]+) ', 1) AS name,
           TRY_CAST(substr(request, strpos(request, ' ') + 1) AS JSON) AS params
  ) r
  JOIN named_queries q ON q.name = r.name
  WHERE json_type(r.params) = 'OBJECT' AND list_has_all(q.parameters, json_keys(r.params))
);

SET GLOBAL quack_authorization_function = 'named_query';
