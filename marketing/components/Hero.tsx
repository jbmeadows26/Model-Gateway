export const APP_URL = "https://model-gateway-two.vercel.app/";
export function BrandMark(){return <svg viewBox="0 0 36 36" aria-hidden="true" fill="none"><path d="M5 10 18 3l13 7v16l-13 7L5 26Z" fill="#5140ae"/><path d="M5 10 18 17v16L5 26Z" fill="#7762ed"/><path d="M18 3 31 10 18 17 5 10Z" fill="#b29aff"/><path d="M12 14 18 10l6 4v10l-6 4v-7l-6-3Z" fill="#151422"/></svg>}
export default function Hero(){
 return <section className="hero wrap" aria-labelledby="hero-heading">
  <div className="hero-copy"><p className="eyebrow">The AI orchestration platform</p>
   <h1 id="hero-heading">Different minds.<br/>One workspace.</h1>
   <p className="subhead">Access AI models, run multi-model comparisons, and tackle research, reasoning, coding, verification and more — in a single, streamlined interface.</p>
   <div className="actions"><a className="primary" href={APP_URL}>Get Started <span aria-hidden="true">↗</span></a><a className="secondary" href="#models">Explore Models</a></div>
   <ul className="hero-benefits"><li>Multiple models</li><li>Unified workspace</li><li>No paid fallback</li></ul>
   <p className="hero-qualification">Free availability varies. Listed models are not necessarily authorized for execution.</p>
  </div>
  <figure className="hero-visual composer-demo">
   <div className="demo-header"><span className="demo-brand"><BrandMark/> model gateway</span><span className="demo-policy">Free routes only</span></div>
   <div className="demo-modes">{["Answers","Fact check","Write code","Review code","Code handoff","Plan jobs","Workflow"].map((m,i)=><span className={i===0?"demo-active":""} key={m}>{m}</span>)}</div>
   <div className="demo-picker"><span>◇ &nbsp; Browse models &nbsp;⌄</span><span>+ Choose models</span></div>
   <div className="demo-composer"><span>Ask multiple models the same question…</span><div className="demo-composer-bottom"><span>◇ &nbsp; Model selection</span><span className="demo-send">↗</span></div></div>
   <figcaption>Workspace illustration · model access varies</figcaption>
  </figure>
 </section>
}
