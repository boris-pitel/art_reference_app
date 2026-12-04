import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPlotCandidates, judgePlotClues, prioritizeSupported } from '../isearch/clue-reranking.js';

test('Terra can promote only retrieved IDs with evidence quoted from their own plot', async () => {
  const candidates = [
    { id: 1, passages: ['A dog escapes into the city.'] },
    { id: 2, passages: ['A police dog helps its handler.'] },
    { id: 3, passages: ['A family adopts a puppy.'] },
  ];
  const supported = await judgePlotClues('film about a police dog', candidates, {
    apiKey: 'fixture',
    async request(url, options) {
      assert.equal(url, 'https://api.openai.com/v1/responses');
      const body = JSON.parse(options.body);
      assert.equal(body.model, 'gpt-6.1-terra');
      assert.equal(body.store, false);
      assert.deepEqual(JSON.parse(body.input).candidates, candidates);
      const matches = [
        { id: 2, quote: 'police dog helps its handler', strength: 'full' },
        { id: 1, quote: 'police dog', strength: 'full' },
        { id: 999, quote: 'police dog', strength: 'full' },
      ];
      return Response.json({
        status: 'completed',
        output: [{ content: [{ type: 'output_text', text: JSON.stringify({ matches }) }] }],
      });
    },
  });
  assert.deepEqual([...supported], [[2, 2]]);
  assert.deepEqual(prioritizeSupported(candidates, supported).map(({ id }) => id), [2, 1, 3]);
  assert.deepEqual(prioritizeSupported(candidates, new Map()), candidates);
});

test('a full remembered premise outranks a partial match and preserves unchecked results', async () => {
  const candidates = [
    { id: 1, passages: ['Musicians disguise themselves as women.'] },
    { id: 2, passages: ['Two musicians flee the mob by disguising themselves as women and joining a band.'] },
    { id: 3, passages: ['A clarinettist finds a new job.'] },
  ];
  const supported = await judgePlotClues('musicians flee the mafia dressed as women and join a band', candidates, {
    apiKey: 'fixture',
    async request() {
      const matches = [
        { id: 1, quote: candidates[0].passages[0], strength: 'partial' },
        { id: 2, quote: candidates[1].passages[0], strength: 'full' },
      ];
      return Response.json({ status: 'completed', output: [
        { content: [{ type: 'output_text', text: JSON.stringify({ matches }) }] },
      ] });
    },
  });
  assert.deepEqual(prioritizeSupported(candidates, supported).map(({ id }) => id), [2, 1, 3]);
});

test('the two models receive the same plot-check request apart from the model ID', async () => {
  const bodies = [];
  const candidates = [{ id: 1, passages: ['An approaching planet threatens Earth.'] }];
  async function request(url, options) {
    bodies.push(JSON.parse(options.body));
    return Response.json({ status: 'completed', output: [
      { content: [{ type: 'output_text', text: '{"matches":[]}' }] },
    ] });
  }
  for (const model of ['gpt-6-luna', 'gpt-6.1-terra']) {
    await checkPlotCandidates('a planet approaches Earth', candidates, { apiKey: 'fixture', model, request });
  }
  assert.equal(bodies[0].model, 'gpt-6-luna');
  assert.deepEqual(bodies[1], { ...bodies[0], model: 'gpt-6.1-terra' });
});

test('only malformed batches are retried and successful matches survive a second failure', async () => {
  const candidates = Array.from({ length: 41 }, (_, i) => ({ id: i + 1, passages: ['A planet threatens Earth.'] }));
  const attempts = new Map();
  const { support, unchecked } = await checkPlotCandidates('a planet threatens Earth', candidates, {
    apiKey: 'fixture',
    async request(url, { body }) {
      const { candidates: batch } = JSON.parse(JSON.parse(body).input);
      const { id } = batch[0];
      const attempt = (attempts.get(id) ?? 0) + 1;
      attempts.set(id, attempt);
      const result = JSON.stringify({ matches: [{ id, quote: 'A planet threatens Earth', strength: 'full' }] });
      const text = id === 41 || (id === 21 && attempt === 1) ? result + '\ninvalid residue' : result;
      return Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text }] }] });
    },
  });
  assert.deepEqual([...attempts], [[1, 1], [21, 2], [41, 2]]);
  assert.deepEqual([...support], [[1, 2], [21, 2]]);
  assert.equal(unchecked, 1);
});
