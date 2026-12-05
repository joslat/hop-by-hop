// 9. Round trips of three flights
// Compare hops with actual rows on the Expand operator.
// On demo/flights.rl it returns 1 row: roundTrips 5234.
MATCH p = (z:Airport {iata: 'ZRH'})-[:ROUTE]->{3}(z)
RETURN count(p) AS roundTrips
