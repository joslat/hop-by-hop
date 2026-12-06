// A coding agent asks the flights store a question over Relate's own MCP server. See spike/agent.mjs.
//
//   node spike/07-agent-over-mcp.mjs
//
// Writes spike/results/07-agent-over-mcp.json. It costs a model call and is not part of the checks.
import { askAgent } from './agent.mjs';

askAgent({
  server: 'flights',
  store: 'demo/flights.rl',
  record: 'spike/results/07-agent-over-mcp.json',
  about: 'A coding agent asked demo/flights.rl a question over Relate\'s MCP server. One run; an agent may word its statements differently on another run.',
  question: 'You are connected to an MCP server named "flights": it is the Relate graph database serving a graph of airports and the direct routes between them, read-only. Use only that server. First read the schema. Then answer with Cypher: starting from the airport whose iata code is ZRH, how many different airports can be reached with one or two flights, and how many paths of one or two flights are there? Reply with the two numbers and the Cypher statements you ran, and nothing else.',
});
