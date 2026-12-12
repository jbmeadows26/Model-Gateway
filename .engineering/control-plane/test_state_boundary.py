"""Synthetic transport tests, not live credential or write qualification."""
import unittest
from unittest.mock import patch,MagicMock
from ledger import GitHubStore,Conflict,URL,BRANCH,API_BASE,STATE_URLS
from state_boundary import SeparatedStateStore,STATE_BASE,STATE_QUERY
from urllib.error import HTTPError

class StateBoundaryTests(unittest.TestCase):
    def setUp(self):
        self.store=SeparatedStateStore("product-read-fixture","state-only-fixture")
        self.body={"branch":BRANCH,"sha":"a"*40,"message":"EG94: fixture","content":"e30="}
    def test_reject_shared_or_empty_credentials(self):
        for a,b in (("same","same"),("","state"),("product"," "),("same ","same")):
            with self.subTest(a=a,b=b):
                with self.assertRaises(ValueError): SeparatedStateStore(a,b)
    def test_all_state_paths_use_only_state_boundary(self):
        with patch.object(self.store,"_state_request",return_value={}) as state,patch.object(GitHubStore,"request") as product:
            for url in STATE_URLS:
                target=STATE_BASE+url[len(API_BASE):]
                self.store.request("GET",url+STATE_QUERY)
                state.assert_called_with("GET",target+STATE_QUERY,None)
                self.store.request("PUT",url,self.body)
                state.assert_called_with("PUT",target,self.body)
            product.assert_not_called()
    def test_product_evidence_is_read_only(self):
        with patch.object(GitHubStore,"request",return_value={}) as product,patch.object(self.store,"_state_request") as state:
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
            response.read.return_value=b"{}"
            self.store.request("PUT",URL,self.body)
            req=opener.return_value.open.call_args.args[0]
            self.assertEqual(req.full_url,STATE_BASE+URL[len(API_BASE):])
            self.assertEqual(req.get_header("Authorization"),"Bearer state-only-fixture")
            self.assertEqual(req.get_method(),"PUT")
    def test_product_http_request_never_uses_state_token(self):
        with patch("ledger.build_opener") as opener:
            response=opener.return_value.open.return_value.__enter__.return_value
            response.read.return_value=b"{}"
            self.store.request("GET",API_BASE+"/pulls/95")
            req=opener.return_value.open.call_args.args[0]
            self.assertEqual(req.full_url,API_BASE+"/pulls/95")
            self.assertEqual(req.get_header("Authorization"),"Bearer product-read-fixture")
    def test_state_conflict_remains_fail_closed(self):
        with patch("state_boundary.build_opener") as opener:
            opener.return_value.open.side_effect=HTTPError("https://api.github.com",409,"conflict",{},None)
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
