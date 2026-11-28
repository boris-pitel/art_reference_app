import datetime
import importlib.util
import pathlib
import unittest

spec = importlib.util.spec_from_file_location('quota', pathlib.Path(__file__).with_name('frame-quota.py'))
quota = importlib.util.module_from_spec(spec)
spec.loader.exec_module(quota)

class QuotaTest(unittest.TestCase):
    def setUp(self):
        self.now = datetime.datetime(2026, 11, 18, tzinfo=datetime.timezone.utc)
    def data(self, rx=0, tx=0, month=11):
        return {'interfaces': [{'name': 'ens5', 'updated': {'timestamp': self.now.timestamp()},
                'traffic': {'month': [{'date': {'year': 2026, 'month': month}, 'rx': rx, 'tx': tx}]}}]}
    def test_both_directions_count(self):
        result = quota.decision(self.data(1_400_000_000_000, 1_300_000_000_000), self.now)
        self.assertTrue(result['blocked'])
        self.assertTrue(result['warning'])
        self.assertEqual(result['observedBytes'], 2_700_000_000_000)
    def test_reserve_warns_before_allowance(self):
        self.assertTrue(quota.decision(self.data(2_350_000_000_000), self.now)['warning'])
        self.assertFalse(quota.decision(self.data(2_350_000_000_000), self.now)['blocked'])
    def test_previous_month_does_not_block_new_month(self):
        self.assertFalse(quota.decision(self.data(9_000_000_000_000, month=10), self.now)['blocked'])
    def test_stale_or_missing_stats_fail_closed(self):
        data = self.data()
        data['interfaces'][0]['updated']['timestamp'] -= 181
        with self.assertRaises(ValueError): quota.decision(data, self.now)
        with self.assertRaises(ValueError): quota.decision({'interfaces': []}, self.now)

if __name__ == '__main__': unittest.main()
