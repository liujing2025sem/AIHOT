import unittest
from datetime import date, timedelta
from reconcile_live_pages_v2 import window

class Reconciliation(unittest.TestCase):
    def test_page_specific_evidence(self):
        live = date(2026, 11, 30)
        days = [live + timedelta(days=i) for i in range(-7, 8) if i]
        slices = {('US', 'gsc', d) for d in days}
        rows = {('US', 'gsc', '/0', d): (8, int(d < live)) for d in days}
        results = [window('US', 'gsc', '/' + str(i), live, 7, days[-1], slices, rows) for i in range(34)]
        self.assertEqual(results[0]['delta']['clicks'], -7)
        self.assertTrue(all(r['delta'] is None for r in results[1:]))
        self.assertEqual(results[0]['post']['clicks'], 0)
        self.assertEqual(window('US','gsc','/0',live,7,days[-2],slices,rows)['status'], 'INSUFFICIENT_WINDOW')
        slices.remove(('US','gsc',days[0]))
        self.assertEqual(window('US','gsc','/0',live,7,days[-1],slices,rows)['status'], 'MISSING_SLICE')

