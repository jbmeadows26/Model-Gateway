"""Owner installation authority, never a QA verdict or credential authority.

The owner is the explicit bootstrap trust root. Shared GitHub identity does not
establish independent human review. Independence after installation is bounded
machine execution of an owner-selected immutable policy, not another persona.
"""
import executor_custody as c

TITLE = 'EG94 QA-v5 reviewer installation authorization v1'

def declaration(head, tree, ci):
    c.need(c.sha40(head) and c.sha40(tree) and c.pos(ci), 'invalid installation identity')
    return (TITLE + '\nRepository: ' + c.REPO + '\nReviewer: ' + head
            + '\nTree: ' + tree + '\nSecurity run: ' + str(ci)
            + '\nRef: ' + c.INDEPENDENT_REVIEWER_BRANCH
            + '\nAuthority: owner bootstrap of automated reviewer; not independent human approval'
            + '\nScope: install-reviewer-only'
            + '\nCredential release: prohibited'
            + '\nQA verdict: not granted\n')

def verify(api, head, comment_id, *, before=None, require_frozen=True):
    c.need(c.sha40(head) and c.pos(comment_id), 'owner reviewer installation not authorized')
    commit = api.get('/git/commits/' + head)
    tree = commit.get('tree', {}).get('sha')
    c.need(commit.get('sha') == head and c.sha40(tree), 'installation tree unavailable')
    ci = c.security_evidence(api, head)
    run = api.get('/actions/runs/' + str(ci))
    comment = api.get('/issues/comments/' + str(comment_id))
    expected = declaration(head, tree, ci)
    c.need(comment.get('id') == comment_id
           and comment.get('issue_url') == 'https://api.github.com' + c.PREFIX + '/issues/100'
           and comment.get('user', {}).get('id') == c.OWNER_ID
           and comment.get('user', {}).get('login') == c.OWNER
           and comment.get('body') == expected
           and comment.get('created_at') == comment.get('updated_at')
           and c.timestamp(comment['created_at']) >= c.timestamp(run['updated_at']),
           'missing exact unedited post-CI owner installation declaration')
    if before is not None:
        c.need(c.timestamp(comment['created_at']) < c.timestamp(before),
               'installation must precede reviewer execution')
    if require_frozen:
        c.frozen(api, head, c.INDEPENDENT_REVIEWER_BRANCH)
    return {'scope': 'install-reviewer-only', 'reviewer': head, 'tree': tree,
            'security_run': ci, 'owner_comment': comment_id,
            'declaration_sha256': c.digest(expected), 'credential_release': False}

def main():
    import argparse
    import os
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('prepare', 'enroll'))
    parser.add_argument('head')
    parser.add_argument('--comment', type=int, default=0)
    args = parser.parse_args()
    c.need(c.sha40(args.head), 'exact reviewer commit required')
    api = c.API(os.environ.pop('GH_TOKEN', ''))
    if args.action == 'prepare':
        commit = api.get('/git/commits/' + args.head)
        c.need(commit.get('sha') == args.head, 'wrong reviewer commit')
        ci = c.security_evidence(api, args.head)
        print(declaration(args.head, commit['tree']['sha'], ci), end='')
        return
    # The CLI never authors/posts the owner declaration. Enrollment has no
    # environment, secret, dispatch, branch-update, or deletion capability.
    proof = verify(api, args.head, args.comment, require_frozen=False)
    path = c.PREFIX + '/git/ref/heads/' + c.INDEPENDENT_REVIEWER_BRANCH
    status, ref = api.call('GET', path, expected=(200, 404))
    if status == 404:
        api.call('POST', c.PREFIX + '/git/refs',
                 {'ref': 'refs/heads/' + c.INDEPENDENT_REVIEWER_BRANCH,
                  'sha': args.head}, expected=(201,))
    else:
        c.need(ref.get('object', {}).get('sha') == args.head,
               'reviewer namespace occupied; never overwrite')
    c.frozen(api, args.head, c.INDEPENDENT_REVIEWER_BRANCH)
    print(c.canonical(proof))

if __name__ == '__main__':
    try:
        main()
    except Exception:
        import sys
        print('BLOCKED: reviewer installation prerequisites not verified; no credential authority granted', file=sys.stderr)
        sys.exit(1)
