"""Pilot-only structural review before executing candidate Python.
The authorized defect is a single comparison in verify(); reject unrelated AST changes.
"""
import ast

def tree(s):
    return ast.dump(ast.parse(s), include_attributes=False)

def validate_patch(original, candidate):
    needle = "reviewer == owner"
    if original.count(needle) != 1:
        raise ValueError("baseline mismatch")
    valid = set()
    for method in ("lower", "casefold"):
        for lhs,rhs in (("reviewer","owner"),("owner","reviewer")):
            replacement = lhs+".strip()."+method+"() == "+rhs+".strip()."+method+"()"
            valid.add(tree(original.replace(needle,replacement)))
    if tree(candidate) not in valid:
        raise ValueError("candidate exceeds authorized semantic change")
