// 1. How many flights from Zurich to everywhere?
// One shortest path to every airport Zurich can reach. Two notices: one is advice, one is a statement.
// On demo/flights.rl it returns 7 rows: flights 1, airports 137; flights 2, airports 1418; flights 3, airports 1237; flights 4, airports 300; flights 5, airports 56; flights 6, airports 16; flights 7, airports 2.
MATCH p = ANY SHORTEST (:Airport {iata: 'ZRH'})-[:ROUTE]->+(x:Airport)
RETURN length(p) AS flights, count(*) AS airports
ORDER BY flights
