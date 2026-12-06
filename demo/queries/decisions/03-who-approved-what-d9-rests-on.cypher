// 3. Who approved what D9 rests on?
// The walk of example 1, D9 itself included, then one more hop to the role that approved each decision.
// On demo/decisions.rl it returns 2 rows: role owner, decisions 6; role reviewer, decisions 3.
MATCH p = (:Decision {key: 'D9'})-[:CITES]->{0,8}(d:Decision)<-[:APPROVED]-(r:Role)
RETURN r.name AS role, count(DISTINCT d) AS decisions
ORDER BY decisions DESC
