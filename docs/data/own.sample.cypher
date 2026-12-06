// A sample for "Your own graph": a small decision trace, the kind of connected context an agent works from.
// It is invented for this page: a team of three agents keeps a small web service, and every decision records
// which earlier decisions it cites, which it supersedes, which agent proposed it and which role approved it.
// No person is in it: the actors are agents and roles. Statements are separated by semicolons.

CREATE (:Agent {name: 'planner'}), (:Agent {name: 'coder'}), (:Agent {name: 'tester'}),
       (:Role {name: 'owner'}), (:Role {name: 'reviewer'});

CREATE (:Decision {key: 'D1', name: 'D1 one store', day: 1}),
       (:Decision {key: 'D2', name: 'D2 cache reads', day: 2}),
       (:Decision {key: 'D3', name: 'D3 retry twice', day: 2}),
       (:Decision {key: 'D4', name: 'D4 cache 60 s', day: 3}),
       (:Decision {key: 'D5', name: 'D5 retry thrice', day: 5}),
       (:Decision {key: 'D6', name: 'D6 prices uncached', day: 6}),
       (:Decision {key: 'D7', name: 'D7 cache 10 s', day: 8}),
       (:Decision {key: 'D8', name: 'D8 alert at 3', day: 9}),
       (:Decision {key: 'D9', name: 'D9 page at night', day: 11});

CREATE (:Task {key: 'T1', name: 'T1 prices'}), (:Task {key: 'T2', name: 'T2 search'}),
       (:Task {key: 'T3', name: 'T3 checkout'}), (:Task {key: 'T4', name: 'T4 alerts'}),
       (:Task {key: 'T5', name: 'T5 reports'}), (:Task {key: 'T6', name: 'T6 import'});

// What each decision cites as precedent.
MATCH (a:Decision), (b:Decision)
WHERE [a.key, b.key] IN [['D2','D1'], ['D3','D1'], ['D4','D2'], ['D5','D3'], ['D6','D2'], ['D6','D4'],
                         ['D7','D6'], ['D8','D5'], ['D9','D8'], ['D9','D7']]
CREATE (a)-[:CITES]->(b);

// What replaced what.
MATCH (a:Decision), (b:Decision)
WHERE [a.key, b.key] IN [['D5','D3'], ['D7','D4']]
CREATE (a)-[:SUPERSEDES]->(b);

// Which agent proposed each decision.
MATCH (g:Agent), (d:Decision)
WHERE [g.name, d.key] IN [['planner','D1'], ['coder','D2'], ['planner','D3'], ['coder','D4'], ['coder','D5'],
                          ['tester','D6'], ['planner','D7'], ['coder','D8'], ['planner','D9']]
CREATE (g)-[:PROPOSED]->(d);

// Which role approved each decision.
MATCH (r:Role), (d:Decision)
WHERE [r.name, d.key] IN [['owner','D1'], ['owner','D2'], ['reviewer','D3'], ['reviewer','D4'], ['owner','D5'],
                          ['owner','D6'], ['owner','D7'], ['reviewer','D8'], ['owner','D9']]
CREATE (r)-[:APPROVED]->(d);

// Which decisions each piece of work followed.
MATCH (t:Task), (d:Decision)
WHERE [t.key, d.key] IN [['T1','D4'], ['T2','D4'], ['T2','D3'], ['T3','D5'], ['T3','D6'], ['T4','D9'],
                         ['T5','D2'], ['T6','D3']]
CREATE (t)-[:FOLLOWED]->(d)
