import unittest
from unittest.mock import patch
import server as s

class Tests(unittest.TestCase):
    def setUp(self):
        s.mode='sandbox'
        s.history.clear()
        s.records.clear()
        self.email={'email':'demo@example.com'}
        self.send=lambda:s.action('/v1/send',self.email)
        self.verify=lambda:s.action('/v1/verify',self.payload)[0]
        self.issue()

    def issue(self):
        status,result=self.send()
        self.assertEqual(status,200)
        self.payload={'id':result['id'],'code':result['preview']}

    def test_single_use(self):
        self.assertEqual(self.verify(),200)
        self.assertEqual(self.verify(),410)

    def test_attempts(self):
        good=self.payload.copy()
        self.payload['code']='000000' if good['code']!='000000' else '111111'
        self.assertEqual([self.verify() for _ in range(5)],[400]*4+[410])
        self.payload=good
        self.assertEqual(self.verify(),410)

    def test_expiry(self):
        with patch('server.time.monotonic',return_value=s.time.monotonic()+301):
            self.assertEqual(self.verify(),410)

    def test_resend(self):
        self.assertEqual(self.send()[0],429)
        with patch('server.time.monotonic',return_value=s.time.monotonic()+31):
            old=self.payload
            self.issue()
            new=self.payload
            self.payload=old
            self.assertEqual(self.verify(),410)
            self.payload=new
            self.assertEqual(self.verify(),200)

    def test_smtp(self):
        with patch.object(s,'mode','smtp'),patch.object(s,'deliver') as deliver:
            self.email={'email':'second@example.com'}
            status,data=self.send()
            self.assertEqual(status,200)
            self.assertNotIn('preview',data)
            self.payload={'id':data['id'],'code':deliver.call_args.args[1]}
            self.assertEqual(self.verify(),200)

    def test_failed_delivery(self):
        with patch.object(s,'mode','smtp'),patch.object(s,'deliver',side_effect=OSError):
            self.email={'email':'second@example.com'}
            self.assertEqual(self.send()[0],502)
            self.assertEqual(len(s.records),1)
