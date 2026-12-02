export const APP_URL = "https://model-gateway-two.vercel.app/";

export default function Hero(){
 return <section className="hero wrap" aria-labelledby="hero-heading">
  <div className="hero-copy"><p className="eyebrow">The AI orchestration platform</p>
   <h1 id="hero-heading">Different minds.<br/>One workspace.</h1>
   <p className="subhead">Access AI models, compare perspectives and coordinate research, coding, verification and more in one streamlined interface.</p>
   <div className="actions"><a className="primary" href={APP_URL}>Get Started <span aria-hidden="true">↗</span></a><a className="secondary" href="#models">Explore Models</a></div>
   <ul className="hero-benefits"><li>Multiple models</li><li>Unified workspace</li><li>No paid fallback</li></ul>
   <p className="hero-qualification">Free availability varies. Listed models are not necessarily authorized for execution.</p>
  </div>
  <figure className="hero-visual">
   <div className="demo-header"><span className="demo-brand">◈ Model Gateway</span><span className="demo-policy">Free routes only</span></div>
   <div className="demo-modes">{["Answers","Fact check","Write code","Review code","Code handoff","Plan jobs","Workflow"].map((m,i)=><span className={i===6?"demo-active":""} key={m}>{m}</span>)}</div>
   <div className="demo-workspace"><div className="demo-panel"><div className="demo-panel-head"><strong>Build workflow</strong><span>Browse models ›</span></div><div className="demo-prompt">Describe your engineering or analysis task…</div><div className="demo-options"><span>Hybrid</span><span>Quality</span><span>Share off</span></div><div className="demo-stage-heading">Workflow stages</div>{["Draft","Review","Test plan","Consolidate"].map((s,i)=><div className="demo-stage" key={s}><b>{i+1}</b><strong>{s}</strong><span>Auto ›</span></div>)}<div className="demo-run">▷ Run workflow</div></div><div className="demo-panel demo-output"><strong>Execution overview</strong><div className="demo-result"><span className="demo-empty-icon">◇</span><strong>Planned workflow</strong><span>Not run</span></div><div className="demo-evidence"><strong>Evidence / trace</strong><span>Model responses appear here after execution.</span><span>Build and tests: not executed</span><span>Delivery: not sent</span></div></div></div>
   <figcaption>Workspace illustration · no execution or model access claimed</figcaption>
  </figure>
 </section>
}
