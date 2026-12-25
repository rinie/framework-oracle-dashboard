-- Named queries of the "live" server. See past.sql for the naming rules.
--
-- live_orders holds the days that aren't in the history yet, and one day more.
-- The backend refreshes it from the source; pages never query the source.

CREATE MACRO live_status() AS TABLE
  SELECT strftime(today, '%Y-%m-%d') AS today, strftime(from_day, '%Y-%m-%d') AS from_day, refreshed_at, ok
  FROM live_state;

CREATE MACRO orders_since(p_after, p_type := NULL) AS TABLE
  SELECT strftime(day, '%Y-%m-%d') AS day, order_type, lines, orders
  FROM live_orders
  WHERE day > CAST(p_after AS DATE) AND (p_type IS NULL OR order_type = p_type)
  ORDER BY ALL;
