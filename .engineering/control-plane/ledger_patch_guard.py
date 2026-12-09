"""Allow only a new missing-lease validation guard; no other semantic changes."""
import ast

def dump(x): return ast.dump(x,include_attributes=False)

def validate_ledger_patch(original,candidate):
    old=ast.parse(original)
    new=ast.parse(candidate)
    funcs=[n for n in new.body if isinstance(n,ast.FunctionDef) and n.name=="validate"]
    if len(funcs)!=1:
        raise ValueError("validator missing")
    fn=funcs[0]
    # Allow an explicit early membership check raising ValueError, with any literal message.
    expected=dump(ast.parse('"lease" not in s',mode="eval").body)
    for i,node in enumerate(fn.body[:2]):
        if (isinstance(node,ast.If) and dump(node.test)==expected and not node.orelse
            and len(node.body)==1 and isinstance(node.body[0],ast.Raise)):
            r=node.body[0]
            if (r.cause is None and isinstance(r.exc,ast.Call) and isinstance(r.exc.func,ast.Name)
                and r.exc.func.id=="ValueError" and not r.exc.keywords and len(r.exc.args)==1
                and isinstance(r.exc.args[0],ast.Constant) and isinstance(r.exc.args[0].value,str)):
                del fn.body[i]
                if dump(new)==dump(old):
                    return
                raise ValueError("candidate includes unrelated changes")
    raise ValueError("candidate missing authorized explicit lease guard")
