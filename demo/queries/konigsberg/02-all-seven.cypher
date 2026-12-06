// 2. And over all seven?
// The question the people of Königsberg asked, as a path query.
// On demo/konigsberg.rl it returns 1 row: walks 0.
MATCH p = (:Land)-[:BRIDGE]-{7}(:Land)
RETURN count(p) AS walks
