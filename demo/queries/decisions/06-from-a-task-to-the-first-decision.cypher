// 6. How is the price list tied to the first decision?
// One shortest chain of FOLLOWED and CITES. The result holds the path itself, so the page lights it directly.
// On demo/decisions.rl it returns 1 rows, each a path.
MATCH p = ANY SHORTEST (:Task {key: 'T1'})-[:FOLLOWED|CITES]->+(:Decision {key: 'D1'})
RETURN p, [n IN nodes(p) | n.name] AS chain
