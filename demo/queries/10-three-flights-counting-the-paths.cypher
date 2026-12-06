// 10. Three flights, counting the paths (slow)
// The same pattern as 5, but a count of paths, not of airports: Relate walks every path. It takes seconds here. Pin 5 and 10 as A and B.
// On demo/flights.rl it returns 1 row: paths 856757.
MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport)
RETURN count(*) AS paths
