import sys
import json
from ffsubsync.ffsubsync import make_parser, run

report_path = sys.argv.pop(1)
result = run(make_parser())
with open(report_path, 'w', encoding='utf-8') as report:
    json.dump(result, report, default=str, indent=2)
sys.exit(result.get('retval', 1))
