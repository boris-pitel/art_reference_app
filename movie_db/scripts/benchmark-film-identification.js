import { filmIdentificationPayload } from '../isearch/identify.js';

const hint = 'about mother famous musician and her 2 daughters. one of the daughters is a cripple .confrontation between mother and daughter started';
const expected = 'Autumn Sonata';
const models = ['gpt-6-luna', 'gpt-6.1-terra'];
const repetitions = 3;
const payload = filmIdentificationPayload(hint, new URLSearchParams());
const apiKey = process.env.OPENAI_API_KEY?.trim();

if (process.argv.includes('--dry-run')) {
  console.log(JSON.stringify({ models, repetitions, request: payload }, null, 2));
} else if (!apiKey) {
  console.error('Set OPENAI_API_KEY in this terminal before running the comparison.');
  process.exitCode = 1;
} else {
  const runs = [];
  for (let run = 1; run <= repetitions; run++) {
    for (const model of models) {
      const started = performance.now();
      try {
        const response = await fetch('https://api.openai.com/v1/responses', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(30000),
          body: JSON.stringify({ ...payload, model }),
        });
        if (!response.ok) throw new Error('OpenAI returned HTTP ' + response.status);
        const data = await response.json();
        const result = data.output?.flatMap(item => item.content ?? []).find(part => part.type === 'output_text');
        if (data.status !== 'completed' || !result) throw new Error('No complete result');
        const { guesses } = JSON.parse(result.text);
        const rank = guesses.findIndex(guess => guess.year === 1978
          && [expected.toLowerCase(), 'höstsonaten'].includes(guess.title.trim().toLowerCase())) + 1;
        const row = { model, run, rank: rank || null, ms: Math.round(performance.now() - started),
          guesses: guesses.map(({ title, year, director }) => ({ title, year, director })) };
        runs.push(row);
        console.log(JSON.stringify(row));
      } catch (error) {
        console.log(JSON.stringify({ model, run, error: error.message }));
        process.exitCode = 1;
      }
    }
  }
  console.log(JSON.stringify({ expected, summary: models.map(model => {
    const results = runs.filter(row => row.model === model);
    return { model, completed: results.length, first: results.filter(row => row.rank === 1).length,
      anywhere: results.filter(row => row.rank !== null).length };
  }) }));
}
