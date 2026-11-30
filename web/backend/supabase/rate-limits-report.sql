-- Read-only: what the durable limiters have counted. SELECT only.

-- Spend-bearing requests accepted per scope per day, and the estimated USD for the game-creation budget.
select scope, date_trunc('day', window_start) as day, count(*) as keys, sum(used) as total
  from public.rv_rate_counters group by 1, 2 order by day desc, scope;

-- Today's global counters against their limits (generate daily cap, game-creation USD budget).
select scope, key, used from public.rv_rate_counters
 where key = 'all' and window_start >= date_trunc('day', now()) order by scope;

-- Busiest keys in the last hour (address, uid or install id).
select scope, key, used from public.rv_rate_counters
 where window_start >= date_trunc('hour', now()) and key <> 'all' order by used desc limit 20;
