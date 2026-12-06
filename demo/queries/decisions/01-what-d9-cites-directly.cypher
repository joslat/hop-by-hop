// 1. What does decision D9 cite directly?
// One hop of precedent. Compare with the next example, which follows CITES as far back as it goes.
// On demo/decisions.rl it returns 2 rows: decision D7 cache 10 s; decision D8 alert at 3.
MATCH p = (:Decision {key: 'D9'})-[:CITES]->(d:Decision)
RETURN d.name AS decision
ORDER BY decision
