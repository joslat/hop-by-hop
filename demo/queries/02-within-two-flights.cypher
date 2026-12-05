// 2. Where can I be within two flights?
// A quantified path. The answer needs the airports, not the paths.
// On demo/flights.rl it returns 1 row: airports 1555.
MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,2}(x:Airport)
RETURN count(DISTINCT x) AS airports
