import { filmIdentificationPayload } from '../isearch/identify.js';
import { normalize } from '../isearch/core.js';

const models = ['gpt-6-luna', 'gpt-6.1-terra'];
const autumn = {
  id: 'autumn-sonata', titles: ['Autumn Sonata', 'Höstsonaten'], year: 1978,
  hint: 'about mother famous musician and her 2 daughters. one of the daughters is a cripple .confrontation between mother and daughter started',
};
const suite = [
  { id: 'mukhtar', titles: ['Ко мне, Мухтар!', 'Give Me a Paw, Mukhtar!', 'Come Here, Mukhtar!', 'Come to Me, Mukhtar!', 'To Me, Mukhtar!', 'Ko mne, Mukhtar!'], year: 1964, hint: 'russian movie about police dog' },
  { id: 'melancholia', titles: ['Melancholia'], year: 2011, hint: 'movie about a planet approaching our Earth with catastrophic consequences' },
  { id: 'some-like-it-hot', titles: ['Some Like It Hot'], year: 1959, hint: 'about group of men running from mafia, they dressed as women and started a jazz band' },
  { id: 'queens-gambit', titles: ["The Queen's Gambit", "Queen's Gambit"], year: 2020, hint: 'i girl named Liza becomes a chess prodigy and chess world champion' },
  { id: 'indignation', titles: ['Indignation'], year: 2016, hint: 'student from Hoboken being drafted and killed  in Korean war' },
  { id: 'carlitos-way', titles: ["Carlito's Way"], year: 1993, hint: 'mafia movie about lawyer who killed mafia member', filters: { actor: 'Al Pacino' } },
  { id: 'do-the-right-thing', titles: ['Do the Right Thing'], year: 1989, hint: 'about very hot day in brooklyn where conflict between local pizza owner and group of young black people grows into riot' },
  { id: 'fear-and-loathing', titles: ['Fear and Loathing in Las Vegas'], year: 1998, hint: 'lawyer and his friend driver travel in the car to Los Vegas. they are under drugs' },
];
const cases = process.argv.includes('--suite') ? suite : [autumn];
const repetitions = 3;
const apiKey = process.env.OPENAI_API_KEY?.trim();

if (process.argv.includes('--dry-run')) {
  console.log(JSON.stringify({ models, repetitions, requests: cases.map(({ id, hint, filters }) => ({
    id, request: filmIdentificationPayload(hint, new URLSearchParams(filters)),
  })) }, null, 2));
} else if (!apiKey) {
  console.error('Set OPENAI_API_KEY in this terminal before running the comparison.');
  process.exitCode = 1;
} else {
  const runs = [];
  for (const { id, hint, filters, titles, year } of cases) {
    const payload = filmIdentificationPayload(hint, new URLSearchParams(filters));
    const accepted = new Set(titles.map(normalize));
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
        const rank = guesses.findIndex(guess => guess.year === year && accepted.has(normalize(guess.title))) + 1;
        const row = { id, model, run, rank: rank || null, ms: Math.round(performance.now() - started),
          guesses: guesses.map(({ title, year, director }) => ({ title, year, director })) };
        runs.push(row);
        console.log(JSON.stringify(row));
      } catch (error) {
        console.log(JSON.stringify({ id, model, run, error: error.message }));
        process.exitCode = 1;
      }
    }
    }
  }
  console.log(JSON.stringify({ cases: cases.map(({ id, titles }) => ({ id, expected: titles[0] })), summary: models.map(model => {
    const results = runs.filter(row => row.model === model);
    return { model, completed: results.length, first: results.filter(row => row.rank === 1).length,
      anywhere: results.filter(row => row.rank !== null).length };
  }) }));
}
