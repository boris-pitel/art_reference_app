"""Private, file-based GPU trial. Input contains only approved movie evidence."""
import json, time, torch
from transformers import AutoTokenizer, AutoModelForSequenceClassification
MODEL = 'BAAI/bge-reranker-v2-m3'
REVISION = '953dc6f6f85a1b2dbfca4c34a2796e7dde08d41e'
tokenizer = AutoTokenizer.from_pretrained(MODEL, revision=REVISION)
model = AutoModelForSequenceClassification.from_pretrained(MODEL, revision=REVISION, torch_dtype=torch.float16).to('cuda').eval()
cases = json.load(open('/workspace/fast-input.json'))
report = {'model': MODEL, 'revision': REVISION, 'cases': []}
with torch.inference_mode():
    for case in cases:
        started = time.perf_counter()
        candidates = case['candidates']
        order = sorted(range(len(candidates)), key=lambda i: len(candidates[i]['plot']))
        scores = [0.0] * len(candidates)
        for start in range(0, len(order), 16):
            batch = order[start:start+16]
            pairs = [[case['query'], 'Title: '+candidates[i]['title']+'\nPlot: '+candidates[i]['plot']] for i in batch]
            inputs = tokenizer(pairs, padding=True, truncation=True, max_length=384, return_tensors='pt').to('cuda')
            values = model(**inputs, return_dict=True).logits.view(-1).float().cpu().tolist()
            for i, score in zip(batch, values): scores[i] = score
        row = {'id': case['id'], 'ms': round((time.perf_counter()-started)*1000), 'scores': [{'id': item['id'], 'score': scores[i]} for i, item in enumerate(candidates)]}
        report['cases'].append(row)
        with open('/workspace/fast-scores.json', 'w') as out: json.dump(report, out)
        print(json.dumps({'id': row['id'], 'ms': row['ms'], 'candidates': len(candidates)}), flush=True)
