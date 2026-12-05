// 7. From a small airport
// The first example from Goroka, Papua New Guinea, which has four routes out.
// On demo/flights.rl it returns 9 rows: flights 1, airports 4; flights 2, airports 29; flights 3, airports 335; flights 4, airports 1614; flights 5, airports 861; flights 6, airports 250; flights 7, airports 60; flights 8, airports 10; flights 9, airports 3.
MATCH p = ANY SHORTEST (:Airport {iata: 'GKA'})-[:ROUTE]->+(x:Airport)
RETURN length(p) AS flights, count(*) AS airports
ORDER BY flights
