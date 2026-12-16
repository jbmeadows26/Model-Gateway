# QA-v5 installation trust root

This is a proposed owner-bootstrap policy, not an independent human approval.
Two sessions sharing the owner's GitHub identity cannot supply independent human
provenance. The owner explicitly chooses the immutable automated policy. The
installed policy then derives its own candidate-specific result from authenticated
GitHub jobs, source blobs, replay controls and the protected sentinel. Neither an
owner declaration nor a successful installation is a security PASS.

The owner declaration binds the exact reviewer commit, full tree, first-attempt
six-job security run and QA-v5 ref. It must be an unedited owner comment on PR 100,
created after CI and before reviewer execution. A missing, altered, foreign or
stale declaration blocks execution. A repository variable carries only its ID;
it cannot supply code, a verdict, or another candidate. GitHub account control is
the explicit root of this installation authority; it is not proof of a distinct
human reviewer. Agents must not post the declaration on the owner's behalf.

After exact-head CI and source review, generate the owner text locally:

```
python3 .engineering/control-plane/executor_reviewer_root.py prepare FULL_REVIEWER_SHA
```

The owner posts that exact text at https://github.com/jbmeadows26/Model-Gateway/pull/100.
Then engineering can run `enroll FULL_REVIEWER_SHA --comment COMMENT_ID` with the
existing GitHub connection. This creates QA-v5 only if absent, never updates or
deletes it, and verifies the existing immutable namespace rules. A conflicting
existing ref blocks enrollment; no bypass or force push is permitted. Set the
existing repository's EG94_REVIEWER_ENROLLMENT_COMMENT variable to that comment ID
before dispatching QA-v5. No real App credential participates in these operations.

Broker-v4 remains the sole child of the installed reviewer with exactly the
existing `expected_enrollment` two-file/three-substitution delta. That source
transformation is not installation authority and does not authorize execution.
Fresh exact broker security CI and provenance, an immutable broker ref, the
protected sentinel, machine-derived QA PASS, a separate post-QA owner action
binding the receipt, protected-environment approval and existing one-time claims
all remain mandatory for real credential release. No installation command retargets
an environment, changes its policy, dispatches an App test, or modifies a secret.

Security must validate the owner-bootstrap policy as an architectural decision,
exact source and dependency tree, live declaration authentication and immutable
ref enforcement, then fresh broker provenance and sentinel evidence. Existing
regressions are necessary checks, not independent acceptance. Until these steps
complete, installation and App authentication are not qualified.
