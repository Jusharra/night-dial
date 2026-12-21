"""Cloud queue regression tests. Provider and cloud requests are mocked."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import cloud_worker as worker
import cloud_workspace as workspace
import studio


class WorkspaceTest(TestCase):
    def test_rehearsal_selection_reaches_the_prompt(self):
        direction,prompt=workspace.direction_from(dict(label='Cue',room=2,angle=2,move=4,
            bpm=124,action='Look up at the audience'),dict(Name='Test artist',Genre='House'))
        self.assertEqual(direction['move'],4)
        for phrase in ('Test artist','Seoul lounge','Mixer detail','Tap a cue pad','124 BPM','Look up'):
            self.assertIn(phrase,prompt)

    def test_owner_gate(self):
        guest=studio.app.test_client()
        self.assertEqual(guest.get('/api/workspace').status_code,401)
        self.assertEqual(guest.post('/api/workspace/1/generate',json={}).status_code,401)

    def test_submission_uses_saved_artist_prompt_and_receipt(self):
        j={'id':4,'artist_id':2,'shot_no':3,'state':'Queued','details':{'prompt':'Saved rehearsal prompt','frame_asset_id':'frame'}}
        remote={'status_url':'https://queue.fal.run/status','response_url':'https://queue.fal.run/result'}
        with TemporaryDirectory() as tmp:
            frame=Path(tmp)/'frame.png';frame.write_bytes(b'image')
            receipt=Path(tmp)/'job.json'
            with patch.dict(os.environ,{'FAL_KEY':'test-only'}), patch.object(worker.cloud,'table',return_value=[j]), \
                 patch.object(worker.cloud,'one',return_value=j), patch.object(worker.cloud,'patch',return_value={**j,'state':'Submitting'}), \
                 patch.object(worker.w,'shot_change'), patch.object(worker.w,'asset',return_value={'mime':'image/png'}), \
                 patch.object(worker.cloud,'materialize',return_value=frame), patch.object(worker,'receipt',return_value=receipt), \
                 patch.object(worker.sol_take,'fal',return_value=remote) as fal, patch.object(worker.w,'job_change') as change:
                worker.movement_step()
                self.assertEqual(fal.call_count,1)
                self.assertEqual(fal.call_args.args[1]['prompt'],'Saved rehearsal prompt')
                self.assertEqual(json.loads(receipt.read_text()),remote)
                self.assertEqual(change.call_args.args[1],'Rendering')
