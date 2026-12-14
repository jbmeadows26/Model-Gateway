"""Synthetic transport tests, not live credential or write qualification."""
import unittest
from unittest.mock import patch,MagicMock
from ledger import GitHubStore,Conflict,URL,BRANCH,API_BASE,STATE_URLS
from state_boundary import SeparatedStateStore,STATE_BASE,STATE_QUERY
from urllib.error import HTTPError

class StateBoundaryTests(unittest.TestCase):
    def setUp(self):
        self.quota=patch("state_boundary.quota_snapshot",return_value={"limit":5000,"remaining":5000,"reset":1})
        self.admission=self.quota.start();self.addCleanup(self.quota.stop)
        self.store=SeparatedStateStore("product-read-fixture","state-only-fixture")
        self.body={"branch":BRANCH,"sha":"a"*40,"message":"EG94: fixture","content":"e30="}
    def test_reject_shared_or_empty_credentials(self):
        for a,b in (("same","same"),("","state"),("product"," "),("same ","same")):
            with self.subTest(a=a,b=b):
                with self.assertRaises(ValueError): SeparatedStateStore(a,b)
    def test_all_state_paths_use_only_state_boundary(self):
        with patch.object(self.store,"_state_request",return_value={}) as state,patch.object(SeparatedStateStore,"_product_request") as product:
            for url in STATE_URLS:
                target=STATE_BASE+url[len(API_BASE):]
                self.store.request("GET",url+STATE_QUERY)
                state.assert_called_with("GET",target+STATE_QUERY,None)
                self.store.request("PUT",url,self.body)
                state.assert_called_with("PUT",target,self.body)
            product.assert_not_called()
    def test_product_evidence_is_read_only(self):
        with patch.object(SeparatedStateStore,"_product_request",return_value={}) as product,patch.object(self.store,"_state_request") as state:
            self.store.request("GET",API_BASE+"/pulls/95")
            product.assert_called_once_with("GET",API_BASE+"/pulls/95",None)
            state.assert_not_called()
            with self.assertRaises(ValueError): self.store.request("PUT",API_BASE+"/contents/README.md",self.body)
    def test_direct_state_transport_rejects_other_paths(self):
        with patch("state_boundary.build_opener") as opener:
            for method,url,body in (
                ("PUT",STATE_BASE+"/contents/README.md",self.body),
                ("PUT",URL,self.body),
                ("PUT",STATE_BASE+URL[len(API_BASE):],dict(self.body,branch="main")),
                ("GET",STATE_BASE+URL[len(API_BASE):]+"?ref=main",None),
                ("POST",STATE_BASE+"/issues",{})):
                with self.subTest(method=method,url=url):
                    with self.assertRaises(ValueError): self.store._state_request(method,url,body)
            opener.assert_not_called()
    def test_state_http_request_never_uses_product_token(self):
        with patch("state_boundary.build_opener") as opener:
            response=opener.return_value.open.return_value.__enter__.return_value
            response.read.return_value=b"{}";response.status=200;response.headers={"X-RateLimit-Remaining":"4999"}
            self.store.request("PUT",URL,self.body)
            req=opener.return_value.open.call_args.args[0]
            self.assertEqual(req.full_url,STATE_BASE+URL[len(API_BASE):])
            self.assertEqual(req.get_header("Authorization"),"Bearer state-only-fixture")
            self.assertEqual(req.get_method(),"PUT")
    def test_product_http_request_never_uses_state_token(self):
        with patch("state_boundary.build_opener") as opener:
            response=opener.return_value.open.return_value.__enter__.return_value
            response.read.return_value=b"{}";response.status=200;response.headers={"X-RateLimit-Remaining":"4999"}
            self.store.request("GET",API_BASE+"/pulls/95")
            req=opener.return_value.open.call_args.args[0]
            self.assertEqual(req.full_url,API_BASE+"/pulls/95")
            self.assertEqual(req.get_header("Authorization"),"Bearer product-read-fixture")
    def test_state_conflict_remains_fail_closed(self):
        with patch("state_boundary.build_opener") as opener:
            opener.return_value.open.side_effect=HTTPError("https://api.github.com",409,"conflict",{"X-RateLimit-Remaining":"4999"},None)
            with self.assertRaises(Conflict): self.store.request("PUT",URL,self.body)


class ActivationTests(unittest.TestCase):
    def test_factory_fails_closed_without_activation_or_separate_token(self):
        from state_boundary import state_store_from_env
        for values in ({},{'GH_TOKEN':'p','EG94_STATE_TOKEN':'s'},{'GH_TOKEN':'p','EG94_STATE_MIGRATION_READY':'true'},{'GH_TOKEN':'p','EG94_STATE_TOKEN':'p','EG94_STATE_MIGRATION_READY':'true'}):
            with patch.dict('os.environ',values,clear=True),self.assertRaises(ValueError):
                state_store_from_env(writable=True)
    def test_read_only_factory_denies_write_before_network(self):
        from state_boundary import state_store_from_env
        with patch.dict('os.environ',{'GH_TOKEN':'p','EG94_STATE_TOKEN':'s','EG94_STATE_MIGRATION_READY':'true'},clear=True):
            store=state_store_from_env()
        body={'branch':BRANCH,'sha':'a'*40,'message':'EG94: fixture','content':'e30='}
        with patch('state_boundary.build_opener') as opener,self.assertRaises(ValueError):
            store.request('PUT',URL,body)
        opener.assert_not_called()
    def test_writer_uses_state_transport_and_never_product_transport(self):
        from state_boundary import state_store_from_env
        with patch.dict('os.environ',{'GH_TOKEN':'p','EG94_STATE_TOKEN':'s','EG94_STATE_MIGRATION_READY':'true'},clear=True):
            store=state_store_from_env(writable=True)
        body={'branch':BRANCH,'sha':'a'*40,'message':'EG94: fixture','content':'e30='}
        with patch.object(store,'_state_request',return_value={}) as state,patch.object(GitHubStore,'request') as product:
            store.request('PUT',URL,body)
            state.assert_called_once_with('PUT',STATE_BASE+URL[len(API_BASE):],body)
            product.assert_not_called()

class StateQuotaTests(unittest.TestCase):
    def setUp(self):
        self.body={"branch":BRANCH,"sha":"a"*40,"message":"EG94: fixture","content":"e30="}
    def test_separate_admission_before_network_and_write(self):
        from state_boundary import QuotaBlocked
        with patch("state_boundary.quota_snapshot",side_effect=[{"limit":5000,"remaining":319,"reset":1}]) as quota,patch("state_boundary.build_opener") as opener:
            a=SeparatedStateStore("p","w")
            with self.assertRaises(QuotaBlocked):a.request("PUT",URL,self.body)
            with self.assertRaises(QuotaBlocked):a.request("GET",API_BASE+"/pulls/95")
            quota.assert_called_once_with("w","writer");opener.assert_not_called()
    def test_product_and_state_read_independent_admission_and_buffer(self):
        from state_boundary import QuotaBlocked
        with patch("state_boundary.quota_snapshot",return_value={"limit":5000,"remaining":5000,"reset":1}) as quota,patch("state_boundary.build_opener") as opener:
            a=SeparatedStateStore("p","r",writable=False)
            r=opener.return_value.open.return_value.__enter__.return_value
            r.status=200;r.read.return_value=b"{}";r.headers={"X-RateLimit-Remaining":"4999"}
            a.request("GET",API_BASE+"/pulls/95")
            r.headers={"X-RateLimit-Remaining":"256"}
            a.request("GET",URL+STATE_QUERY)
            with self.assertRaises(QuotaBlocked):a.request("GET",URL+STATE_QUERY)
            self.assertEqual([x.args for x in quota.call_args_list],[("p","product"),("r","reader")])
            self.assertEqual(opener.return_value.open.call_count,2)
    def test_rate_denial_not_conflict_and_no_retry(self):
        import io
        from state_boundary import QuotaBlocked
        for status,headers,body in ((403,{"X-RateLimit-Remaining":"0"},b'{"message":"API rate limit exceeded"}'),
            (429,{"X-RateLimit-Remaining":"4999"},b'{}'),
            (403,{"X-RateLimit-Remaining":"4999","Retry-After":"3"},b'{"message":"Forbidden"}'),
            (409,{},b'{}')):
            with patch("state_boundary.quota_snapshot",return_value={"limit":5000,"remaining":5000,"reset":1}),patch("state_boundary.build_opener") as opener:
                a=SeparatedStateStore("p","w")
                opener.return_value.open.side_effect=HTTPError(URL,status,"fixture",headers,io.BytesIO(body))
                with self.assertRaises(QuotaBlocked):a.request("PUT",URL,self.body)
                with self.assertRaises(QuotaBlocked):a.request("PUT",URL,self.body)
                opener.return_value.open.assert_called_once()

class TransportTargetTests(unittest.TestCase):
    def test_direct_metered_transport_cannot_bypass_scope(self):
        from state_boundary import SeparatedStateStore
        a=SeparatedStateStore("p","w")
        with patch("state_boundary.quota_snapshot") as quota,patch("state_boundary.build_opener") as opener:
            for token,role,method,url,body in (
                ("p","product","GET",URL+STATE_QUERY,None),
                ("w","writer","GET",STATE_BASE+"/contents/README.md?ref=main",None),
                ("p","writer","GET",STATE_BASE+URL[len(API_BASE):]+STATE_QUERY,None),
                ("w","writer","GET",URL+STATE_QUERY,None)):
                with self.subTest(url=url,role=role),self.assertRaises(ValueError):
                    a._execute(token,role,method,url,body)
            quota.assert_not_called();opener.assert_not_called()
    def test_rehearsal_scope_cannot_touch_original_or_production(self):
        import restricted_worker_rehearsal as r
        import state_qualification as q
        a=r.RehearsalStore("p","r","w")
        with patch("state_boundary.quota_snapshot") as quota,patch("state_boundary.build_opener") as opener:
            for branch in (q.DISPOSABLE,q.LEGACY,"main"):
                with self.assertRaises(ValueError):
                    a._execute("w","writer","PUT",r.URL,q.payload(branch,"a"*40,b"{}"))
            with self.assertRaises(ValueError):
                a.reader._execute("r","reader","GET",q.read_url(q.STATE,q.NAMES[-1],q.DISPOSABLE),None)
            with self.assertRaises(ValueError):
                a.request("GET",URL+STATE_QUERY)
            a.suspend()
            with self.assertRaises(ValueError):a._execute("w","writer","GET",r.READ,None)
            quota.assert_not_called();opener.assert_not_called()
