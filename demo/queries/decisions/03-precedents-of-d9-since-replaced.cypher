// 3. Which of D9's precedents were later replaced?
// A walk back over CITES, then one hop against SUPERSEDES. Both precedents it finds are three steps back: a question about the direct citations would miss them.
// On demo/decisions.rl it returns 2 rows: precedent D3 retry twice, replacedBy D5 retry thrice; precedent D4 cache 60 s, replacedBy D7 cache 10 s.
MATCH p = (:Decision {key: 'D9'})-[:CITES]->+(d:Decision)<-[:SUPERSEDES]-(newer:Decision)
RETURN DISTINCT d.name AS precedent, newer.name AS replacedBy
ORDER BY precedent
