import sys
from datetime import timedelta
import srt

source, target, duration = sys.argv[1], sys.argv[2], float(sys.argv[3])
with open(source, encoding='utf-8-sig') as handle:
    cues = list(srt.parse(handle.read()))
clean = []
for cue in cues:
    if 'movie info:' in cue.content.lower() or 'http://subedit.com.pl' in cue.content.lower():
        continue
    if cue.start.total_seconds() >= duration:
        if cue.start.total_seconds() - duration > 15:
            raise RuntimeError('Subtitle content extends too far beyond this movie edition')
        continue
    cue.end = min(cue.end, timedelta(seconds=duration))
    clean.append(cue)
if len(clean) < 100:
    raise RuntimeError('Incomplete English track')
with open(target, 'w', encoding='utf-8') as handle:
    handle.write(srt.compose(clean))
