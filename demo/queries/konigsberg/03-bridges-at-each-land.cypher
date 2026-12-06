// 3. How many bridges touch each land mass?
// Read the rows under Result: every land mass has an odd number of bridges. Euler's argument: a walk over every bridge once can have at most two such land masses, its start and its end.
// On demo/konigsberg.rl it returns 4 rows: land Kneiphof, bridges 5; land Lomse, bridges 3; land North bank, bridges 3; land South bank, bridges 3.
MATCH (a:Land)
RETURN a.name AS land, COUNT { (a)-[:BRIDGE]-() } AS bridges
ORDER BY bridges DESC, land
