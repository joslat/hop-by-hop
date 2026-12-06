// 1. Walk over six bridges, each only once
// A path never uses a relationship twice, so every walk Relate finds crosses six different bridges.
// On demo/konigsberg.rl it returns 1 row: walks 256.
MATCH p = (:Land)-[:BRIDGE]-{6}(:Land)
RETURN count(p) AS walks
