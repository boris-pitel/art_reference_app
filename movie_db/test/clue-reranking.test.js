import test from 'node:test';
import assert from 'node:assert/strict';
import { judgePlotClues, prioritizeSupported } from '../isearch/clue-reranking.js';

test('Luna can promote only retrieved IDs with evidence quoted from their own plot', async () => {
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
      assert.equal(body.model, 'gpt-6-luna');
      assert.equal(body.store, false);
      assert.deepEqual(JSON.parse(body.input).candidates, candidates);
      const matches = [
        { id: 2, quote: 'police dog helps its handler' },
        { id: 1, quote: 'police dog' },
        { id: 999, quote: 'police dog' },
      ];
      return Response.json({
        status: 'completed',
        output: [{ content: [{ type: 'output_text', text: JSON.stringify({ matches }) }] }],
      });
    },
  });
  assert.deepEqual([...supported], [2]);
  assert.deepEqual(prioritizeSupported(candidates, supported).map(({ id }) => id), [2, 1, 3]);
  assert.deepEqual(prioritizeSupported(candidates, new Set()), candidates);
});
