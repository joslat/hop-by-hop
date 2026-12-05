// 6. Every way to Sydney with the fewest flights
// The result holds the paths themselves.
// On demo/flights.rl it returns 12 rows, each a path.
MATCH p = ALL SHORTEST (:Airport {iata: 'ZRH'})-[:ROUTE]->+(:Airport {iata: 'SYD'})
RETURN p
