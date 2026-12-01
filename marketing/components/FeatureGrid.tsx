const features = [
  { title: "Intelligent Routing", body: "Match your task with suitable AI models based on capabilities, availability, performance and cost.", nodes: ["Task","Role","Model"], note: "Current routing uses reviewed role evidence where available and heuristics otherwise. Live performance and quotas are not guaranteed." },
  { title: "Collaborative Intelligence", body: "Assign different models to different stages of a task, creating coordinated workflows rather than isolated conversations.", nodes: ["Develop","Review","Deliver"], note: "Hosted execution depends on eligible authorized routes." },
  { title: "Independent Verification", body: "Compare responses, identify inconsistencies and challenge conclusions before accepting an output.", nodes: ["Answer A","Answer B","Compare"], note: "Evidence coverage is limited; model agreement is not proof." },
  { title: "Software Engineering", body: "Plan, generate, examine, refine and test code through specialized AI workflows.", nodes: ["Write","Examine","Test"], note: "Reviewed Git patch delivery is implemented; independent build/test execution and live repository certification remain separate." },
  { title: "Workflow Automation", body: "Transform repetitive assignments into structured, repeatable AI processes.", nodes: ["Plan","Export","Run"], note: "Authorized manual native CI execution is implemented. Hosted unattended scheduling is not enabled." },
  { title: "Cost Optimization", body: "Prioritize available free and cost-effective models without unnecessarily compromising task requirements.", nodes: ["Eligible","Free","Route"], note: "No paid fallback; free availability and quotas vary." },
];

export default function FeatureGrid() {
  return <section className="wrap section" id="capabilities" aria-labelledby="feature-heading">
    <p className="eyebrow">Capabilities</p><h2 id="feature-heading">One platform. Multiple possibilities.</h2>
    <div className="bento grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {features.map((f,i)=><article className="feature panel" key={f.title}>
        <div className="feature-visual" aria-hidden="true"><span className="feature-index">0{i+1}</span><div className="node-row">{f.nodes.map((n,j)=><span className="node-unit" key={n}>{j>0&&<span className="connector">→</span>}<span className="node">{n}</span></span>)}</div></div>
        <h3>{f.title}</h3><p>{f.body}</p><p className="qualification">{f.note}</p>
      </article>)}
    </div>
  </section>
}
