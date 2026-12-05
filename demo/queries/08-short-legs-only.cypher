// 8. Short legs only
// A predicate inside the quantified pattern.
// On demo/flights.rl it returns 1 row: airports 337.
MATCH (:Airport {iata: 'ZRH'})-[r:ROUTE WHERE r.km < 800]->{1,3}(x:Airport)
RETURN count(DISTINCT x) AS airports
