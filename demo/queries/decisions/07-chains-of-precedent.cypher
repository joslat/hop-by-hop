// 7. Every chain of precedent, by its length
// All paths over CITES. Look at how the pattern ran on the Expand operator.
// On demo/decisions.rl it returns 5 rows: steps 1, chains 10; steps 2, chains 9; steps 3, chains 7; steps 4, chains 4; steps 5, chains 1.
MATCH p = (:Decision)-[:CITES]->+(:Decision)
RETURN length(p) AS steps, count(*) AS chains
ORDER BY steps
