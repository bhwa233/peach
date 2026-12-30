import tempfile
import time
import unittest
from datetime import date, timedelta
from pathlib import Path
from threading import Event, Lock
from unittest.mock import patch

from peach.resource_jobs import lifetime
from peach.wants_magnets import MagnetSearch


class ResourceJobTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.release = Event()
        self.addCleanup(self.release.set)
        self.calls = []
        self.lock = Lock()
        self.store = MagnetSearch(self.root, fetcher=self.fetch)
        self.jobs = self.store.jobs

    def fetch(self, root, code, *, retry_source, **kwargs):
        with self.lock:
            self.calls.append((code, retry_source))
        if retry_source == 'javbus':
            self.release.wait(5)
        name = 'shared' if retry_source in ('manko', 'sukebei') else retry_source
        row = dict(id=name, origins=[retry_source], uri="https://example.org/" + name,
                   protocol="url", name=name, attributes=[], size="", files="")
        return dict(state="ready", items=[row], complete=True)

    def until(self, job, check, timeout=4):
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            result = self.jobs.query('EXM-001', {'job': job})
            if check(result):
                return result
            time.sleep(.02)
        self.fail('resource query timed out')

    def finish(self, job):
        return self.until(job, lambda row: row['state'] != 'busy')

    def test_progress_dedup_and_cache(self):
        job = self.jobs.query('EXM-001', {})['job']
        self.assertEqual(self.jobs.query('EXM-001', {})['job'], job)
        partial = self.until(job, lambda row: len(row['items']) == 2)
        self.assertEqual(partial['state'], 'busy')
        self.release.set()
        final = self.finish(job)
        self.assertEqual(len(final['items']), 3)
        self.assertTrue(final['complete'])
        self.assertEqual(next(row['origins'] for row in final['items'] if row['id'] == 'shared'), ['manko','sukebei'])
        self.assertTrue(self.jobs.query('EXM-001', {})['cached'])
        self.assertEqual(len(self.calls), 4)
        self.assertTrue(MagnetSearch(self.root).jobs.query('EXM-001', {})['cached'])

    def test_cancel_only_releases_the_current_view(self):
        token = self.jobs.query('EXM-001', {'watcher': 'tab1'})['job']
        self.assertEqual(self.jobs.query('EXM-001', {'watcher': 'tab2'})['job'], token)
        self.assertFalse(self.jobs.cancel(token, 'unknown'))
        self.assertTrue(self.jobs.cancel(token, 'tab1'))
        self.assertFalse(self.jobs.running['EXM-001'].stop.is_set())
        self.release.set()
        self.assertTrue(self.finish(token)['complete'])
        self.assertNotIn(token, self.jobs.watchers)

    def test_queue_cancel_and_late_worker(self):
        self.jobs.configure(dict(works=1, sources=['javbus']))
        job = self.jobs.query('EXM-001', {})['job']
        self.assertTrue(self.jobs.query('EXM-002', {})['queued'])
        self.assertTrue(self.jobs.cancel(job))
        self.assertEqual(self.finish(job)['sources']['javbus']['state'], 'cancelled')
        self.release.set()
        self.assertNotIn('EXM-001', self.store.cache)

    def test_timeout_and_single_retry(self):
        self.jobs.configure(dict(timeout=2, sources=['manko', 'javbus']))
        result = self.finish(self.jobs.query('EXM-001', {})['job'])
        self.assertEqual(result['sources']['javbus']['state'], 'timeout')
        self.assertFalse(result['complete'])
        self.assertEqual(len(result['items']), 1)
        self.release.set()
        result = self.finish(self.jobs.query('EXM-001', {'retry_source':'javbus'})['job'])
        self.assertEqual(len(result['items']), 2)
        self.assertTrue(result['complete'])
        self.assertEqual([source for _,source in self.calls].count('manko'), 1)

    def test_stale_first_and_disabled_sources(self):
        self.jobs.configure(dict(sources=['manko','javbus']))
        self.release.set()
        self.finish(self.jobs.query('EXM-001', {})['job'])
        self.store.saved_wall['EXM-001'] -= 86500
        self.release.clear()
        stale = self.jobs.query('EXM-001', {})
        self.assertTrue(stale['cache_stale'])
        self.assertEqual(len(stale['items']), 2)
        self.release.set()
        self.finish(stale['job'])
        self.assertEqual({source for _,source in self.calls}, {'manko','javbus'})

    def test_cooldown_and_validation(self):
        for invalid in ({'works': 0}, {'sources': []}, {'timeout': True}, {'sources':['unknown']}, {'parallel': 5}):
            with self.assertRaises(ValueError):
                self.jobs.configure(invalid)
        self.jobs.configure(dict(sources=['javdb']))
        with patch('peach.resource_jobs.paused_until',return_value=time.time()+120):
            result = self.finish(self.jobs.query('EXM-001', {})['job'])
        self.assertEqual(result['sources']['javdb']['state'], 'cooldown')
        self.assertFalse(self.calls)

    def test_cache_windows(self):
        today = date.today()
        for age, hours in [(-1,2),(2,4),(8,12),(45,24),(200,168)]:
            released = (today-timedelta(days=age)).isoformat()
            self.assertEqual(lifetime(released, dict(complete=True,items=[1])), hours*3600)
        self.assertEqual(lifetime(None, dict(complete=True,items=[])),3600)

    def test_nonprogressive_and_persisted_settings(self):
        self.jobs.configure(dict(sources=['manko','javbus'], progressive=False, parallel=1, reviews=False))
        reloaded = MagnetSearch(self.root, fetcher=self.fetch).jobs
        self.assertEqual(reloaded.options, self.jobs.options)
        job = self.jobs.query('EXM-001', {})['job']
        partial = self.until(job, lambda row: row['sources']['manko']['state'] == 'ready')
        self.assertEqual(partial['items'], [])
        self.release.set()
        self.assertEqual(len(self.finish(job)['items']), 2)

    def test_total_deadline_includes_queue_time(self):
        self.jobs.configure(dict(works=1, total=3, sources=['javbus']))
        job = self.jobs.query('EXM-001', {})['job']
        queued = self.jobs.query('EXM-002', {})
        token, start, last = self.jobs.waiting['EXM-002']
        self.jobs.waiting['EXM-002'] = (token, start-4, last)
        result = self.jobs.query('EXM-002', {'job':queued['job']})
        self.assertEqual(result['sources']['javbus']['state'], 'timeout')
        self.release.set()
        self.finish(job)

    def test_cancel_prevents_followup_requests(self):
        from peach.scraping_access import RESOURCE_LIMIT, resource_timeout
        event = Event()
        token = RESOURCE_LIMIT.set((event, time.monotonic()+3))
        try:
            self.assertLessEqual(resource_timeout(15), 3)
            event.set()
            with self.assertRaises(TimeoutError):
                resource_timeout(15)
        finally:
            RESOURCE_LIMIT.reset(token)

    def test_switching_titles_releases_an_unobserved_job(self):
        self.jobs.configure(dict(works=1, sources=['javbus']))
        token = self.jobs.query('EXM-001', {})['job']
        self.jobs.running['EXM-001'].last_seen -= 5
        self.assertTrue(self.jobs.query('EXM-002', {})['queued'])
        self.assertEqual(self.finish(token)['sources']['javbus']['state'], 'cancelled')

    def test_concurrency_is_per_title_and_per_source(self):
        self.jobs.configure(dict(works=2, parallel=2))
        a = self.jobs.query('EXM-001', {})['job']
        b = self.jobs.query('EXM-002', {})['job']
        self.assertNotEqual(a, b)
        self.assertTrue(self.jobs.query('EXM-003', {})['queued'])
        self.release.set()
        self.finish(a)
        for _ in range(150):
            if self.jobs.query('EXM-002', {'job':b})['state'] == 'ready':
                break
            time.sleep(.02)
        self.assertTrue(self.jobs.query('EXM-002', {})['cached'])


class ResourceNotifications(unittest.IsolatedAsyncioTestCase):
    async def test_progress_does_not_trigger_catalog_updates(self):
        import asyncio
        from peach.ingest_notices import IngestNotices
        bus = IngestNotices()
        events = bus.events()
        await anext(events)
        bus.resource_changed('abcdefghijkl-private')
        bus.resource_changed('abcdefghijkl-private')
        self.assertEqual(await asyncio.wait_for(anext(events), 1), 'event: resources\ndata: abcdefghijkl\n\n')
        bus.changed()
        self.assertEqual(await asyncio.wait_for(anext(events), 1), 'data: catalog\n\n')
        await events.aclose()
        self.assertFalse(bus._listeners)
