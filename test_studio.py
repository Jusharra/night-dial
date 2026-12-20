import os, tempfile, unittest, json
from pathlib import Path
from unittest.mock import patch
import studio as s

class StudioTest(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        patcher=patch.object(s,"ROOT",Path(temp.name))
        patcher.start()
        self.addCleanup(patcher.stop)
        s.init()
        self.client=s.app.test_client()
        self.assertEqual(self.client.get("/api/state").status_code,401)
        self.assertEqual(self.post("login",dict(key=s.TOKEN)),200)

    def post(self,path,x):
        return self.client.post("/api/"+path,json=x,headers={"X-Studio":"owner"}).status_code

    def test_owner_only(self):
        guest=s.app.test_client()
        for path in ["/take","/api/take/cue","/api/take/video","/studio", "/studio/", "/studio/index.html", "/admin/index.html", "/owner.js", "/_astro/studio.js"]:
            self.assertEqual(guest.get(path).status_code,401)
        with guest.get("/admin") as response:
            self.assertNotIn(b"Movement studio",response.data)
        with self.client.get("/admin") as response:
            self.assertIn(b"Movement studio",response.data)
        self.assertEqual(self.client.get("/admin/index.html").status_code,404)
        self.assertEqual(self.post("logout",{}),200)
        self.assertEqual(self.client.get("/studio/").status_code,401)

    def test_revision(self):
        row=self.client.get("/api/state").json["records"][0]
        row["data"]["Name"]="Alternate"
        self.assertEqual(self.post("save",row),200)
        self.assertEqual(self.post("save",row),409)

    def test_license(self):
        x=dict(kind="Licenses",data=dict(Start="2027-01-01",Expiry="2026-12-01",Licensee="Test"))
        self.assertEqual(self.post("save",x),400)
        x["data"]["Expiry"]="2027-01-31"
        self.assertEqual(self.post("save",x),200)

    @patch.dict(os.environ,TWITCH_RTMP_URL="rtmps://invalid.invalid/key")
    def test_approval(self):
        job=dict(Action="Twitch",Confirm="BROADCAST",Release="6")
        self.assertEqual(self.post("queue",job),409)
        row=self.client.get("/api/state").json["records"][-1]
        row["data"].update(Status="Approved",Evidence="test")
        self.assertEqual(self.post("save",row),200)
        self.assertEqual(self.post("queue",job),200)
        row["rev"]+=1
        self.assertEqual(self.post("save",row),200)
        with s.db() as c:
            from werkzeug.exceptions import Conflict
            with self.assertRaises(Conflict):
                s.approved(c,json.loads(c.execute("SELECT data FROM jobs").fetchone()[0]))

    def test_private(self):
        self.assertEqual(self.client.get("/private/studio.db").status_code,404)
        self.assertEqual(self.client.get("/api/files/owner-key.txt").status_code,404)
        self.assertEqual(self.client.post("/api/logout").status_code,403)
        self.assertEqual(self.post("queue",{"Action":"Music","Prompt":"test"}),400)

    def test_render(self):
        import wave
        name="1"*32+".wav"
        with wave.open(str(s.asset(name)),"wb") as f:
            f.setparams((1,2,44100,0,"NONE",""))
            f.writeframes(bytes(88200))
        job=dict(Action="Render",Portrait="sol.png",Audio=name)
        self.assertEqual(self.post("queue",job),200)
        with s.db() as c:
            c.execute("UPDATE jobs SET state='Running'")
        self.assertGreater(s.asset(s.execute(1,"Render",job)).stat().st_size,1000)

