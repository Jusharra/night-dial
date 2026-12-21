"""Verify the owner queue without invoking a billable endpoint."""
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import studio
import movement


class MovementTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        patcher = patch.object(studio, 'ROOT', root)
        patcher.start()
        self.addCleanup(patcher.stop)
        studio.init()
        (root/'frames').mkdir()
        for i in (3,4):
            (root/'frames'/f'{i:02}.png').write_bytes(b'test')
        self.client = studio.app.test_client()
        self.assertEqual(self.post('/api/login', {'key':studio.TOKEN}).status_code, 200)
        self.addCleanup(patch.stopall)

    def post(self,path,data=None):
        return self.client.post(path,json=data or {},headers={'X-Studio':'owner'})

    def test_owner_only(self):
        guest=studio.app.test_client()
        self.assertEqual(guest.get('/api/movements').status_code,401)
        self.assertEqual(guest.get('/api/movements/3/frame').status_code,401)
        self.assertEqual(guest.post('/api/movements/generate',json={}).status_code,401)

    def test_paid_queue_requires_key_ready_and_exact_confirmation(self):
        plan={'ids':[3,4],'confirm':'GENERATE','cents':256}
        with patch.dict(os.environ,{},clear=True):
            self.assertEqual(self.post('/api/movements/generate',plan).status_code,409)
        self.assertEqual(self.post('/api/movements/3/ready').status_code,200)
        with patch.dict(os.environ,{'FAL_KEY':'fake-test-key'}):
            self.assertEqual(self.post('/api/movements/generate',plan).status_code,409)
            self.assertEqual(self.post('/api/movements/4/ready').status_code,200)
            self.assertEqual(self.post('/api/movements/generate',{**plan,'cents':0}).status_code,400)
            self.assertEqual(self.post('/api/movements/generate',plan).status_code,200)
            self.assertEqual(self.post('/api/movements/generate',plan).status_code,409)
            # Unclear provider response pauses the queue. It must not retry this charge.
            with patch.object(movement,'fal',side_effect=TimeoutError) as provider:
                movement.step(studio.db,studio.ROOT)
                movement.step(studio.db,studio.ROOT)
                self.assertEqual(provider.call_count,1)
            rows=self.client.get('/api/movements').json['shots']
            self.assertEqual(rows[2]['state'],'Check provider')
            self.assertEqual(rows[3]['state'],'Ready')


if __name__=='__main__':
    unittest.main()
