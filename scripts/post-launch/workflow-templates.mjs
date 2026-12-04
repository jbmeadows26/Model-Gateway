// Post-launch candidate: pure configuration library, never executes a model.
// No credentials, prompt, consent, scheduling, network, billing or delivery.
// Import the generated JSON via the existing Stages workflow template importer.
// Exact identifiers here are syntax-checked only; runtime authorization and
// independent weight/lineage verification remain mandatory.
const TEMPLATES = {
  "release-review": {
    "kind": "engineering",
    "description": "Propose changes, independently review, then consolidate findings. No release or deployment.",
    "roles": [
      [
        "develop",
        []
      ],
      [
        "review",
        [
          0
        ]
      ],
      [
        "test",
        [
          0
        ]
      ],
      [
        "consolidate",
        [
          0,
          1,
          2
        ]
      ]
    ]
  },
  "evidence-synthesis": {
    "kind": "research",
    "description": "Two distinct model analyses, independent review and synthesis. No external source retrieval.",
    "roles": [
      [
        "research",
        []
      ],
      [
        "research",
        []
      ],
      [
        "review",
        [
          0,
          1
        ]
      ],
      [
        "consolidate",
        [
          0,
          1,
          2
        ]
      ]
    ]
  },
  "data-reconciliation": {
    "kind": "data",
    "description": "Analyze supplied data, review assumptions and consolidate discrepancies.",
    "roles": [
      [
        "data",
        []
      ],
      [
        "review",
        [
          0
        ]
      ],
      [
        "consolidate",
        [
          0,
          1
        ]
      ]
    ]
  },
  "incident-triage": {
    "kind": "engineering",
    "description": "Analyze supplied incident evidence, independently review and propose tests; no remediation execution.",
    "roles": [
      [
        "research",
        []
      ],
      [
        "review",
        [
          0
        ]
      ],
      [
        "test",
        [
          0
        ]
      ],
      [
        "consolidate",
        [
          0,
          1,
          2
        ]
      ]
    ]
  },
  "requirements-test-plan": {
    "kind": "engineering",
    "description": "Propose implementation and test coverage, review independently, synthesize remaining gaps.",
    "roles": [
      [
        "develop",
        []
      ],
      [
        "test",
        [
          0
        ]
      ],
      [
        "review",
        [
          0,
          1
        ]
      ],
      [
        "consolidate",
        [
          0,
          1,
          2
        ]
      ]
    ]
  }
};
export function compileTemplate(id,assignments){
 if(typeof id!=="string"||!Object.hasOwn(TEMPLATES,id))throw Error("Unknown template");
 const spec=TEMPLATES[id];
 if(!Array.isArray(assignments)||assignments.length!==spec.roles.length)throw Error("Assign one exact native model per stage");
 const models=Array.from(assignments);
 for(const model of models){
  const match=typeof model==="string"&&model.match(/^native::(openai|anthropic|gemini|deepseek|groq|mistral|xai|cerebras|together|fireworks)::([A-Za-z0-9][A-Za-z0-9_.:/-]{0,255})$/);
  if(!match||match[2].split("/").some(x=>x==="."||x===".."))throw Error("Exact native model required");
 }
 if(id==="evidence-synthesis"&&models[0]===models[1])throw Error("Distinct research models required");
 const ancestors=(i)=>{const all=new Set();function visit(j){if(all.has(j))return;all.add(j);spec.roles[j][1].forEach(visit);}spec.roles[i][1].forEach(visit);return all;};
 const steps=spec.roles.map(([role,deps],i)=>{
  if(role==="review"&&[...ancestors(i)].some(j=>models[j]===models[i]))throw Error("Reviewer must differ from every dependency model");
  return {id:"s"+(i+1),role,model:models[i],dependsOn:deps.map(j=>"s"+(j+1))};
 });
 return {schema:"model-gateway.workflow-template.v1",workflow:{mode:"manual",kind:spec.kind,strategy:"balanced",failover:false,maxAttempts:steps.length,independentReview:true,steps}};
}
export function listTemplates(){
 return Object.entries(TEMPLATES).map(([id,s])=>({id,kind:s.kind,description:s.description,stages:s.roles.map(([role,deps],i)=>({id:"s"+(i+1),role,dependsOn:deps.map(j=>"s"+(j+1))}))}));
}
