// 3. The same walk, counting the paths
// Compare with 2: the same pattern, a different frontier_decline.
// On demo/flights.rl it returns 1 row: paths 11880.
MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,2}(x:Airport)
RETURN count(*) AS paths
