export const APP_URL = "https://model-gateway-two.vercel.app/";

const nodes = [
  { x: 70, y: 82, name: "Reason" },
  { x: 240, y: 42, name: "Research" },
  { x: 410, y: 82, name: "Code" },
  { x: 70, y: 232, name: "Review" },
  { x: 410, y: 232, name: "Test" },
];

export default function Hero() {
  return <section className="hero wrap" aria-labelledby="hero-heading">
    <div className="hero-copy">
      <p className="eyebrow">Intelligence, orchestrated.</p>
      <h1 id="hero-heading">One gateway.<br/><span>Limitless intelligence.</span></h1>
      <p className="subhead">The intelligence you need. Working together.</p>
      <p>Stop switching between AI platforms. Start making them work together. Model Gateway brings AI models, intelligent automation, independent verification and software engineering into one unified workspace. Choose your models or let the platform determine the most efficient way to accomplish your objective.</p>
      <div className="actions"><a className="primary" href={APP_URL}>Get Started <span aria-hidden="true">↗</span></a><a className="secondary" href="#models">Explore Models</a></div>
    </div>
    <figure className="hero-visual">
      <svg viewBox="0 0 480 370" role="img" aria-labelledby="graph-title graph-desc">
        <title id="graph-title">Model Gateway coordinated intelligence</title><desc id="graph-desc">Reason, research, code, review and test roles connect to a central gateway and a consolidated result. Illustrative workflow, not an execution record.</desc>
        <defs><radialGradient id="halo"><stop stopColor="#3768b1" stopOpacity=".32"/><stop offset="1" stopColor="#3768b1" stopOpacity="0"/></radialGradient><linearGradient id="cube"><stop stopColor="#b9d8ff"/><stop offset="1" stopColor="#628ee7"/></linearGradient></defs>
        <circle cx="240" cy="160" r="145" fill="url(#halo)"/>
        {[64,92,120].map(r=><circle key={r} cx="240" cy="160" r={r} fill="none" stroke="#294262" strokeDasharray="3 8"/>)}
        {nodes.map(n=><g key={n.name}><path d={`M ${n.x} ${n.y} Q ${n.x} 160 240 160`} stroke="#577da9" strokeWidth="1.5" fill="none" strokeDasharray="5 5"/><rect x={n.x-55} y={n.y-19} width="110" height="38" rx="8" fill="#101e31" stroke="#496689"/><text x={n.x} y={n.y+5} fill="#e3edfc" textAnchor="middle" fontSize="14">{n.name}</text></g>)}
        <path d="M240 211 V302" fill="none" stroke="#83afff" strokeWidth="2"/>
        <circle cx="240" cy="160" r="51" fill="#12243b" stroke="#6fa4f0"/>
        <path d="M240 125 270 142 270 178 240 195 210 178 210 142Z M210 142 240 160 270 142 M240 160V195" fill="#223d61" stroke="url(#cube)" strokeWidth="2.5" strokeLinejoin="round"/>
        <rect x="145" y="302" width="190" height="42" rx="10" fill="#182f4c" stroke="#83afff"/><text x="240" y="328" fill="#e9f3ff" textAnchor="middle" fontSize="15">Consolidated result</text>
      </svg>
      <figcaption>Illustrative coordinated workflow</figcaption>
    </figure>
  </section>
}
