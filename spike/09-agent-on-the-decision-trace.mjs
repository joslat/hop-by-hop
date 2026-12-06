// A coding agent asks the decision trace a question over Relate's own MCP server. See spike/agent.mjs.
//
//   node spike/09-agent-on-the-decision-trace.mjs
//
// The decision trace is invented for this project (docs/data/decisions.json): this run shows an agent reading
// connected context through Relate, not that the context is real. The question needs a walk of unknown length
// and then a hop against a relationship's direction.
// Writes spike/results/09-agent-on-the-decision-trace.json. It costs a model call and is not part of the checks.
import { askAgent } from './agent.mjs';

askAgent({
  server: 'decisions',
  store: 'demo/decisions.rl',
  record: 'spike/results/09-agent-on-the-decision-trace.json',
  about: 'A coding agent asked demo/decisions.rl, an invented decision trace, a question over Relate\'s MCP server. One run; an agent may word its statements differently on another run.',
  question: 'You are connected to an MCP server named "decisions": it is the Relate graph database serving a small decision trace of a team of agents, read-only. Use only that server. First read the schema. A new task must follow the decision whose key is D9. Before it starts, answer with Cypher: which decisions does D9 rest on, directly or through other decisions it cites, that have since been superseded, and by which decision? Reply with one line per case and the Cypher statements you ran, and nothing else.',
});
