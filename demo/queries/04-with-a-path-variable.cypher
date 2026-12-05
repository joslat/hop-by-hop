// 4. The same, with a path variable
// Compare with 3: the same rows. Look at the time.
// On demo/flights.rl it returns 1 row: paths 11880.
MATCH p = (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,2}(x:Airport)
RETURN count(p) AS paths
