// 4. Every walk from the Kneiphof, by its length
// The pattern allows up to seven bridges. Look at where the answer stops.
// On demo/konigsberg.rl it returns 6 rows: bridges 1, walks 5; bridges 2, walks 10; bridges 3, walks 24; bridges 4, walks 56; bridges 5, walks 88; bridges 6, walks 48.
MATCH p = (:Land {name: 'Kneiphof'})-[:BRIDGE]-{1,7}(:Land)
RETURN length(p) AS bridges, count(*) AS walks
ORDER BY bridges
