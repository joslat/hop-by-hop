// 4. Which work followed a decision that was later replaced?
// A task, the decision it followed, and what superseded it: one path over two kinds of relationship, in two directions.
// On demo/decisions.rl it returns 4 rows: task T1 prices, followed D4 cache 60 s, replacedBy D7 cache 10 s; task T2 search, followed D3 retry twice, replacedBy D5 retry thrice; task T2 search, followed D4 cache 60 s, replacedBy D7 cache 10 s; task T6 import, followed D3 retry twice, replacedBy D5 retry thrice.
MATCH p = (t:Task)-[:FOLLOWED]->(old:Decision)<-[:SUPERSEDES]-+(now:Decision)
RETURN t.name AS task, old.name AS followed, now.name AS replacedBy
ORDER BY task, followed
