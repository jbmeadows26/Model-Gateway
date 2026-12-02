import Hero, { APP_URL } from "../components/Hero";
import FeatureGrid from "../components/FeatureGrid";

const steps = [
 ["Define","Describe what you want to accomplish."],
 ["Configure","Choose your models and assign their roles, or use intelligent model selection."],
 ["Collaborate","Route assignments across specialized AI models."],
 ["Verify","Compare outputs, identify weaknesses and perform relevant checks."],
 ["Deliver","Receive a consolidated result, with supporting findings and completed verification clearly identified."]
];
const audiences = [
 ["Developers","Coordinate AI-powered development, examination and testing."],
 ["Researchers","Compare findings and evaluate competing interpretations."],
 ["Businesses","Build repeatable intelligence workflows and manage AI resource costs."],
 ["Creators","Combine different creative perspectives and capabilities."],
 ["AI Power Users","Move beyond individual chat interfaces and take control of multi-model intelligence."]
];
const dimensions = ["Reasoning","Coding","Research","Speed","Context capacity","Cost","Availability","Supported capabilities"];
const engineering = ["Architecture and planning","Code generation","Independent code review","Debugging","Security examination","Testing and validation","Documentation","Repository integration"];

export default function Page() {
 return <>
   <a className="skip" href="#main">Skip to content</a>
   <header className="site-header"><div className="wrap nav"><a className="brand" href="./" aria-label="Model Gateway home"><span className="brand-mark" aria-hidden="true">◈</span> model gateway</a><nav aria-label="Main navigation"><a href="#capabilities">Product</a><a href="#models">Models</a><a href="#workflow">Use cases</a><a href="#developers">Developers</a></nav><a className="primary nav-cta" href={APP_URL}>Open Model Gateway</a></div></header>
   <main id="main">
   <Hero/>
   <section className="wrap section value"><div className="benefit-grid">{[["◇","Access models","Discover eligible models and broader catalog listings."],["⌘","Work across tasks","Research, reason, code and verify."],["◫","Compare perspectives","Compare independent responses and examine evidence."],["⇄","Orchestrate workflows","Coordinate roles and dependencies across models."]].map(([icon,title,body])=><article key={title}><span className="benefit-icon" aria-hidden="true">{icon}</span><div><h3>{title}</h3><p>{body}</p></div></article>)}</div></section>
   <FeatureGrid/>
   <section className="wrap section split" id="models"><div><p className="eyebrow">Model library</p><h2>The right intelligence for the right task.</h2><p>Explore AI models across leading providers and open-source ecosystems. Compare models by:</p><ul className="pills">{dimensions.map(d=><li key={d}>{d}</li>)}</ul><p>Discover what each model does best, then put it to work.</p><p className="qualification">Reviewed role evidence can inform selection; the offline evaluation suite is not a live model leaderboard. Live eligibility varies.</p><a className="primary" href={APP_URL}>Explore the Model Library</a></div><div className="panel model-preview"><div className="preview-head"><strong>Model discovery</strong><span>Illustration</span></div><div className="search-illustration">Search models or providers</div>{["Reasoning","Coding","Research"].map((x,i)=><div className="model-preview-row" key={x}><span className="model-glyph" aria-hidden="true">{["◇","⌘","◎"][i]}</span><strong>{x}</strong><span>Capability</span></div>)}<p className="qualification">Open the workspace for the current eligible catalog.</p></div></section>
   <section className="wrap section" id="workflow"><p className="eyebrow">How it works</p><h2>From objective to outcome.</h2><ol className="steps">{steps.map(([name,desc],i)=><li className="panel" key={name}><span className="step-number">0{i+1}</span><h3>{name}</h3><p>{desc}</p></li>)}</ol></section>
   <section className="wrap section split" id="developers"><div><p className="eyebrow">Developer experience</p><h2>Build beyond the limitations of a single model.</h2><p>Give every stage of software development the intelligence it deserves. From initial architecture and code generation to independent examination, testing and final engineering, Model Gateway is designed to coordinate an entire development workflow.</p><a className="primary" href={APP_URL}>Explore Developer Tools</a></div><ul className="panel engineering">{engineering.map(x=><li key={x}>{x}{["Testing and validation","Repository integration"].includes(x)&&<span className="qualification">Reviewed patch delivery is available through authorized Git workflows; integrated build execution remains upcoming.</span>}</li>)}</ul></section>
   <section className="wrap section"><p className="eyebrow">Control &amp; flexibility</p><h2>Your workflow. Your rules.</h2><p>You decide how intelligence works for you. Choose your preferred models, configure their responsibilities, establish cost preferences and determine how much control the platform has over execution. Prefer simplicity? Intelligent orchestration can help manage those decisions for you.</p><div className="three-grid">{[["Manual Control","Select models and define their individual responsibilities."],["Intelligent Selection","Select models using task and role heuristics."],["Custom Workflows","Configure reusable stages and dependencies."]].map(([title,body])=><article className="panel" key={title}><h3>{title}</h3><p>{body}</p></article>)}</div></section>
   <section className="wrap section split"><div><p className="eyebrow">Connectivity</p><h2>Less friction. More intelligence.</h2><p>Connect supported AI providers through one centralized workspace. Use account-based authorization wherever providers support it, with dedicated API configuration for providers that require credentials. No unnecessary complexity. No pretending every provider works the same way.</p><p className="qualification">Hosted Gateway sign-in uses GitHub identity. Approved native model routes use separate server-side authorization. Account access does not guarantee model access, and no paid fallback is enabled.</p></div><div className="panel connection-preview"><span className="model-glyph" aria-hidden="true">◈</span><h3>One account. Separately approved model access.</h3><p>Availability depends on provider authorization and quotas.</p><a className="secondary" href={APP_URL}>Open workspace</a></div></section>
   <section className="wrap section split"><div><p className="eyebrow">Transparency</p><h2>Know what went into your results.</h2><p>AI shouldn’t be a black box. Understand which models participated, what responsibilities they performed, where disagreements occurred and which verification steps were completed. Make informed decisions about the intelligence you receive.</p></div><div className="panel transparency-preview"><div className="preview-head"><strong>Performance intelligence</strong><span>Illustration</span></div>{["Models involved","Stages completed","Verification status"].map(t=><div className="model-preview-row" key={t}><strong>{t}</strong><span>Shown in context</span></div>)}<p className="qualification">No performance metrics are simulated.</p></div></section>
   <section className="wrap section" aria-label="Who it’s for"><div className="audiences">{audiences.map(([title,body])=><article className="panel" key={title}><h3>{title}</h3><p>{body}</p></article>)}</div></section>
   <section className="wrap section closing"><h2>The future of AI isn’t one model. It’s knowing how to make them work together.</h2><p>Discover a more connected, flexible and intelligent way to work with artificial intelligence.</p><a className="primary" href={APP_URL}>Open Model Gateway</a></section>
   </main>
   <footer className="wrap footer"><strong>Model Gateway</strong><span>Intelligence, orchestrated.</span><span>No paid fallback. Free availability varies.</span></footer>
 </>
}
