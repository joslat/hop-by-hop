// Fewest flights from Zurich to every airport that can be reached from it.
// Returns one row per number of flights: how many airports are that far away.
// On demo/flights.rl: 7 rows; 137, 1418, 1237, 300, 56, 16, 2 airports for 1 to 7 flights.
MATCH p = ANY SHORTEST (:Airport {iata: 'ZRH'})-[:ROUTE]->+(x:Airport)
RETURN length(p) AS flights, count(*) AS airports
ORDER BY flights
