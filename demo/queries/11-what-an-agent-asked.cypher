// 11. What an agent asked (a recorded statement)
// A coding agent wrote this statement over Relate's MCP server (spike/results/07-agent-over-mcp.json). It asks for the airports and for the paths in one statement, so Relate walks every path: look at kernel.rung and frontier_decline.
// On demo/flights.rl it returns 1 row: airports 1555, paths 11880.
MATCH p = (a:Airport {iata: 'ZRH'})-[:ROUTE*1..2]->(b:Airport) RETURN count(DISTINCT b) AS airports, count(p) AS paths
