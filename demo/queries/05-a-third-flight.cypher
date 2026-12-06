// 5. Add a third flight
// Relate sweeps the graph once: look at kernel.rung and the frontier counters on the Expand operator. Compare with 10, which counts the paths of the same pattern.
// On demo/flights.rl it returns 1 row: airports 2792.
MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport)
RETURN count(DISTINCT x) AS airports
