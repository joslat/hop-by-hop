// 1. What does decision D9 rest on?
// Precedent, however far back: the pattern follows CITES one or more times. Each hop that lights is one step of precedent.
// On demo/decisions.rl it returns 8 rows: decision D7 cache 10 s, steps 1; decision D8 alert at 3, steps 1; decision D5 retry thrice, steps 2; decision D6 prices uncached, steps 2; decision D2 cache reads, steps 3; decision D3 retry twice, steps 3; decision D4 cache 60 s, steps 3; decision D1 one store, steps 4.
MATCH p = (:Decision {key: 'D9'})-[:CITES]->+(d:Decision)
RETURN d.name AS decision, min(length(p)) AS steps
ORDER BY steps, decision
