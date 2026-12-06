// 2. And over all seven?
// This is the question the people of Königsberg asked. A walk over all seven would cross every bridge once, and there is none: that is Euler's answer, given here by a path query.
// On demo/konigsberg.rl it returns 1 row: walks 0.
MATCH p = (:Land)-[:BRIDGE]-{7}(:Land)
RETURN count(p) AS walks
