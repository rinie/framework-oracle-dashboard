-- Named queries of the "past" server. Every table macro is a query that pages
-- can call, unless its name starts with an underscore. Start parameters with
-- p_, because a parameter can't have the same name as a column.
--
-- Filter on the partition column (ym) as well as the day, otherwise DuckDB
-- reads every file.

CREATE MACRO _history(p_from, p_to) AS TABLE
  SELECT day, order_type, lines, orders
  FROM read_parquet('{{history}}/ym=*/data.parquet', hive_partitioning = true, hive_types = {ym: VARCHAR})
  WHERE ym BETWEEN strftime(CAST(p_from AS DATE), '%Y-%m') AND strftime(CAST(p_to AS DATE), '%Y-%m')
    AND day BETWEEN CAST(p_from AS DATE) AND CAST(p_to AS DATE);

-- The last complete day. Pages split their period on this date.
CREATE MACRO history_status() AS TABLE
  SELECT closed_through, refreshed_at
  FROM read_json('{{history}}/status.json', columns = {closed_through: 'VARCHAR', refreshed_at: 'VARCHAR'});

CREATE MACRO orders_by_day(p_from, p_to, p_type := NULL) AS TABLE
  SELECT strftime(day, '%Y-%m-%d') AS day, order_type, lines, orders
  FROM _history(p_from, p_to)
  WHERE p_type IS NULL OR order_type = p_type
  ORDER BY ALL;
