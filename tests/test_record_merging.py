import copy
import unittest
from unittest.mock import patch
from server import DEFAULT, MergeConflict, merge_document, public_data, valid
from api.cloud import CloudRecords, AuthenticationError, authenticate


def payload(base, desired, receipt):
    return {'id': receipt * 32, 'base': base, 'data': desired}


class RecordMergeTests(unittest.TestCase):
    def setUp(self):
        self.base = copy.deepcopy(DEFAULT)

    def test_concurrent_manual_passes_and_receipts(self):
        a, b = copy.deepcopy(self.base), copy.deepcopy(self.base)
        a['students']['학생 1']['passed'] = [1]
        b['students']['학생 1']['passed'] = [2]
        first = merge_document(payload(self.base, a, 'a'), self.base)
        second = merge_document(payload(self.base, b, 'b'), first)
        self.assertEqual(second['students']['학생 1']['passed'], [1, 2])
        self.assertEqual(second['students']['학생 1']['wrong'], {})
        self.assertIs(merge_document(payload(self.base, b, 'b'), second), second)

    def test_outfit_legacy_compatibility_and_validation(self):
        record = self.base['students']['학생 1']
        record.pop('outfitId', None)
        self.assertTrue(valid(self.base))
        for outfit in ('default', 'school'):
            record['outfitId'] = outfit
            self.assertTrue(valid(self.base))
        record['outfitId'] = 'unknown'
        self.assertFalse(valid(self.base))

    def test_outfit_change_merges_with_other_student_progress(self):
        base = copy.deepcopy(self.base)
        base['students']['가상 학생 B'] = copy.deepcopy(base['students']['학생 1'])
        desired, current = copy.deepcopy(base), copy.deepcopy(base)
        desired['students']['학생 1']['outfitId'] = 'school'
        current['students']['학생 1']['passed'] = [1]
        current['students']['학생 1']['wrong'] = {'2,3': 1}
        current['students']['가상 학생 B']['outfitId'] = 'default'
        result = merge_document(payload(base, desired, 'e'), current)
        self.assertEqual(result['students']['학생 1']['outfitId'], 'school')
        self.assertEqual(result['students']['학생 1']['passed'], [1])
        self.assertEqual(result['students']['학생 1']['wrong'], {'2,3': 1})
        self.assertEqual(result['students']['가상 학생 B']['outfitId'], 'default')

    def test_removal_keeps_other_records(self):
        base = copy.deepcopy(self.base)
        base['students']['학생 1']['passed'] = [1, 2]
        desired = copy.deepcopy(base)
        desired['students']['학생 1']['passed'] = [2]
        current = copy.deepcopy(base)
        current['students']['학생 1']['passed'].append(3)
        result = merge_document(payload(base, desired, 'c'), current)
        self.assertEqual(public_data(result)['students']['학생 1']['passed'], [2, 3])

    def test_student_rename_preserves_record_and_rejects_concurrent_edits(self):
        base = copy.deepcopy(self.base)
        base['students']['학생 1'].update(passed=[1, 2], wrong={'2,3': 2}, outfitId='school')
        desired = copy.deepcopy(base)
        desired['students']['가상 학생 변경'] = desired['students'].pop('학생 1')
        desired['active'] = '가상 학생 변경'
        result = merge_document(payload(base, desired, 'f'), base)
        self.assertEqual(result['students']['가상 학생 변경'], base['students']['학생 1'])
        self.assertNotIn('학생 1', result['students'])
        concurrent = copy.deepcopy(base)
        concurrent['students']['학생 1']['passed'].append(3)
        with self.assertRaises(MergeConflict):
            merge_document(payload(base, desired, 'f'), concurrent)

    @patch('api.cloud.configuration', return_value=('https://example.supabase.co', 'public', 'sb_secret_test'))
    @patch('api.cloud.request_json')
    def test_cloud_compare_and_swap_retries_without_losing_records(self, request, _config):
        desired = copy.deepcopy(self.base)
        desired['students']['학생 1']['passed'] = [2]
        other = copy.deepcopy(self.base)
        other['students']['학생 1']['passed'] = [1]
        merged = merge_document(payload(self.base, desired, 'd'), other)
        request.side_effect = [
            [{'version': 0, 'document': self.base}], [],
            [{'version': 1, 'document': other}],
            [{'version': 2, 'document': merged}],
        ]
        store = CloudRecords('00000000-0000-4000-8000-000000000000')
        result = store.commit(payload(self.base, desired, 'd'))
        self.assertEqual(result['document']['students']['학생 1']['passed'], [1, 2])
        self.assertNotIn('Authorization', store.headers)
        self.assertIn('version=eq.1', request.call_args_list[3].args[0])

    def test_unauthenticated_requests_are_rejected(self):
        with self.assertRaises(AuthenticationError):
            authenticate(None)


if __name__ == '__main__':
    unittest.main()
