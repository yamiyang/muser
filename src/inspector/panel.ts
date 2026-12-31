// Only static markup lives here. Application data is inserted with textContent.
const paths = {
  float: 'M3 5h18v14H3z M12 10h6v6h-6z',
  dock: 'M3 5h18v14H3z M14 5v14',
  close: 'M6 6l12 12M6 18 18 6',
  pick: 'M9 3H3v6M15 3h6v6M3 15v6h6M10 10l11 4-5 2-2 5z',
  flash: 'M3 12h4l3-8 4 16 3-8h4',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  copy: 'M9 9h11v12H9z M15 6V3H4v12h2',
  cube: 'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10',
  region: 'M3 8V4h5M16 4h5v4M3 16v4h5M21 16v4h-5M9 12h6M12 9v6',
  expand: 'M9 6l6 6-6 6',
};

export function icon(name: keyof typeof paths) {
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}

export const panel = `
<style>
:host{all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;color-scheme:dark;
 --bg:#131822;--line:#2b3342;--soft:#98a8bf;--ink:#e8eef8;--accent:#63e2c5;
 color:var(--ink);font:13px/1.5 system-ui,sans-serif;letter-spacing:normal;text-align:left}
*{box-sizing:border-box} svg{flex:none;vertical-align:middle}
.box{position:absolute;overflow:hidden;transform-origin:0 0}
.highlight{background:#21b6ff30;box-shadow:inset 0 0 0 2px #2fa7ff}
.flash{box-shadow:inset 0 0 0 2px #48e994;background:#41ef8721}
.flash.highlight{box-shadow:inset 0 0 0 2px #2fa7ff,inset 0 0 0 4px #48e994}
.tag,#notice{position:absolute;padding:4px 9px;font:600 12px/18px system-ui,sans-serif;color:#fff;background:#1366b5;
 border-radius:5px;box-shadow:0 2px 8px #10182840;white-space:nowrap;max-width:95vw;overflow:hidden;text-overflow:ellipsis}
#panel{position:absolute;pointer-events:auto;background:var(--bg);border:1px solid var(--line);box-shadow:0 8px 36px #05091645;
 display:flex;flex-direction:column;overflow:hidden;isolation:isolate;scrollbar-color:#3b4556 transparent;scrollbar-width:thin}
#panel.floating{border-color:#424c60;border-radius:13px}
#resize{position:absolute;z-index:1;touch-action:none;left:0;top:0;width:7px;height:100%;cursor:ew-resize}
#panel.bottom #resize{width:100%;height:9px;cursor:ns-resize}
#panel.floating #resize{left:auto;top:auto;bottom:2px;right:2px;width:18px;height:18px;cursor:nwse-resize;background:linear-gradient(135deg,transparent 48%,#7b899d 48% 53%,transparent 53% 65%,#7b899d 65% 70%,transparent 70%)}
header,.tools,.bar,button,.row,.search,.group{display:flex;align-items:center;gap:7px}
header{height:48px;padding:0 11px 0 17px;flex:none;background:#191f2b;border-bottom:1px solid var(--line);user-select:none;touch-action:none;cursor:move}
header strong{font-size:14px;letter-spacing:-.2px;margin-right:auto}header strong span{font-weight:400;color:#b0bdd1}
#logo{width:17px;height:17px;background:linear-gradient(140deg,#74f5ca,#6ba6ff);clip-path:polygon(0 0,50% 38%,100% 0,100% 75%,72% 100%,72% 48%,50% 65%,28% 48%,28% 100%,0 75%)}
button,input{font:inherit;color:inherit;cursor:pointer;border:0;background:none;min-width:0}
button{justify-content:center;padding:6px;flex:none;border-radius:6px;color:#b8c6db;line-height:18px}
button:hover,.row:hover{background:#253042;color:white}button:focus-visible,.row:focus-visible,input:focus-visible{outline:2px solid #6faeff;outline-offset:-2px}
button[aria-pressed=true]{background:#184039;color:var(--accent);box-shadow:inset 0 0 0 1px #23574e}
.tools{padding:10px 13px 5px}.tools button{font-weight:500;font-size:12px;padding:7px 10px}
.search{background:#0f131b;border:1px solid var(--line);border-radius:6px;margin:5px 14px 9px;padding-left:9px;color:var(--soft)}
.search input{flex:1;cursor:text;padding:5px;color:var(--ink);font-size:12px}input::placeholder{color:#8796ae}
.bar{padding:0 15px 6px}.bar,.group{font:600 10px/17px system-ui,sans-serif;letter-spacing:1px;color:var(--soft);text-transform:uppercase}
.bar span:last-child{margin-left:auto}#tree,#details{overflow:auto;overscroll-behavior:contain;min-height:0}
#tree{flex:4;padding:0 0 7px}#details{flex:6;border-top:1px solid #394354;padding:14px 16px 22px;background:#161c27}
.row{cursor:pointer;min-height:29px;user-select:none;padding-right:16px;font:12px/19px ui-monospace,monospace;white-space:nowrap}
.row>span{overflow:hidden;text-overflow:ellipsis}.row>svg{color:#82b6ff}.row.mark>svg{color:#7adac2}
.row button{width:16px;padding:3px 0;margin-right:-3px}.row[aria-expanded=true] button{transform:rotate(90deg)}
.row:not([aria-expanded]) button{visibility:hidden}.row[aria-selected=true]{background:#203b57;color:#edf7ff;box-shadow:inset 3px 0 #71b5ff}
.row small{margin-left:auto;color:var(--soft);font-size:11px}.row small.hot{color:var(--accent)}
#overview h3{margin:0;font-size:15px}#overview p{margin:5px 0 16px;color:var(--soft);font-size:12px}
#overview table{width:100%;border-collapse:collapse;color:var(--ink);font-size:12px;text-align:right;font-variant-numeric:tabular-nums}
#overview th{font-weight:500;color:var(--soft);white-space:nowrap}#overview :is(th,td){padding:6px 3px;border-bottom:1px solid var(--line)}
#overview tr>:first-child{text-align:left;overflow-wrap:anywhere}#overview td:nth-child(2){color:var(--accent)}
#title{display:flex;align-items:center;gap:6px}#title strong{font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-right:auto}
#title button{font-size:12px}#path{font:11px/17px ui-monospace,monospace;color:var(--soft);overflow-wrap:anywhere;max-height:51px;overflow:auto;scrollbar-width:thin}
#bounds{margin:10px 0 14px;display:flex;gap:6px 13px;flex-wrap:wrap;font:12px/20px ui-monospace,monospace}#bounds span{color:var(--soft)}
.group{margin:13px 0 6px}.group span{margin-left:auto;text-transform:none;letter-spacing:0;font-weight:400;font-size:11px}
#metrics{display:grid;grid-template-columns:repeat(3,1fr);border-radius:8px;border:1px solid #313d50;background:#101621;padding:10px 0}
#metrics div{padding:0 11px;display:grid;gap:2px;color:var(--soft);font-size:11px}#metrics div+div{border-left:1px solid var(--line)}
#metrics b{font:600 16px/21px ui-monospace,monospace;color:var(--ink)}#metrics div:first-child b{color:var(--accent)}
#layers{margin-top:7px;font-size:11px;color:var(--soft);white-space:pre-line;font-variant-numeric:tabular-nums}
.property{display:grid;grid-template-columns:38% 1fr 25px;align-items:center;gap:6px;min-height:30px;border-bottom:1px solid var(--line);font:12px/18px ui-monospace,monospace}
.property span{overflow-wrap:anywhere}.property span+span{color:#91dac7;user-select:text}.property button{padding:3px}
#notice{bottom:13px;left:50%;transform:translateX(-50%);background:#3b495e;pointer-events:none}#notice:empty{display:none}
.empty{color:var(--soft);padding:6px 16px;font-size:12px}
@media(max-height:590px),(max-width:620px){header{height:37px}.tools{padding:4px 9px 0}.search{margin:4px 10px}.bar{display:none}
 #details{padding:8px 12px 18px}.row{min-height:31px}#bounds{margin:5px 0}.group{margin-top:7px}.tools button{padding:6px 10px}}
</style>
<div id="overlay" aria-hidden="true"></div>
<section id="panel" aria-label="Motmot Inspector">
 <header><i id="logo"></i><strong>Motmot <span>Inspector</span></strong>
 <button id="float" title="Float" aria-label="Float">${icon('float')}</button>
 <button id="close" title="Close" aria-label="Close">${icon('close')}</button></header>
 <div class="tools"><button id="pick" title="Pick element" aria-pressed="false">${icon(
   'pick'
 )}Pick element</button>
 <button id="flash" aria-pressed="false">${icon('flash')}Flash paints</button></div>
 <label class="search">${icon(
   'search'
 )}<input type="search" placeholder="Filter components and regions" aria-label="Filter components and regions"></label>
 <div class="bar"><span>Elements</span><span>Paints / s</span></div>
 <div id="tree" role="tree" aria-label="Elements"></div>
 <div id="details">
  <div id="overview">
   <h3>No selection</h3><p>Select a tree item or use Pick element on the canvas.</p>
   <div class="group">Root paints</div>
   <table><thead><tr><th>Root</th><th>Per second</th><th>Last · ms</th><th>Total</th></tr></thead><tbody></tbody></table>
  </div>
  <div id="selection" hidden>
  <div id="title"><strong></strong><button id="copy" title="Copy path">${icon('copy')}Copy path</button>
   <button id="clear" title="Clear selection" aria-label="Clear selection">${icon('close')}</button></div>
  <div id="path"></div><div id="bounds"></div>
  <div class="group">Paints<span id="owner"></span></div>
  <div id="metrics"><div><b></b>Per second</div><div><b></b>Last · ms</div><div><b></b>Total</div></div>
  <div id="layers"></div><div id="properties"></div>
  </div>
 </div>
 <div id="resize"></div><div id="notice" role="status"></div>
</section>`;

export function position(shadow: ShadowRoot, signal: AbortSignal) {
  const panel = shadow.querySelector('section')!;
  const header = shadow.querySelector('header')!;
  const button = shadow.querySelector<HTMLButtonElement>('#float')!;
  const grip = shadow.querySelector<HTMLElement>('#resize')!;
  let floating = false,
    width = 380,
    height = innerHeight * 0.78,
    left = innerWidth - 405,
    top = 26;
  let dockHeight = innerHeight * 0.55;
  const small = () => innerWidth <= 620;
  const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
  function layout() {
    const bottom = !floating && small();
    const w = bottom ? innerWidth : clamp(width, 295, innerWidth);
    const h = clamp(floating ? height : bottom ? dockHeight : innerHeight, 270, innerHeight);
    panel.className = floating ? 'floating' : bottom ? 'bottom' : '';
    Object.assign(panel.style, {
      width: `${w}px`,
      height: `${h}px`,
      left: `${floating ? clamp(left, 0, innerWidth - w) : innerWidth - w}px`,
      top: `${floating ? clamp(top, 0, innerHeight - h) : innerHeight - h}px`,
    });
  }
  function toggle() {
    floating = !floating;
    button.title = floating ? 'Dock' : 'Float';
    button.setAttribute('aria-label', button.title);
    button.innerHTML = icon(floating ? 'dock' : 'float');
    layout();
  }
  button.onclick = toggle;
  for (const handle of [grip, header]) {
    handle.onpointerdown = (event) => {
      if ((event.target as HTMLElement).closest('button') || event.button !== 0) return;
      const rect = panel.getBoundingClientRect();
      handle.setPointerCapture(event.pointerId);
      handle.onpointermove = (move) => {
        const dx = move.clientX - event.clientX,
          dy = move.clientY - event.clientY;
        if (handle === header) {
          if (!floating) toggle();
          left = rect.left + dx;
          top = rect.top + dy;
        } else if (floating) {
          width = Math.min(rect.width + dx, innerWidth - rect.left);
          height = Math.min(rect.height + dy, innerHeight - rect.top);
        } else if (small()) dockHeight = rect.height - dy;
        else width = rect.width - dx;
        layout();
      };
      handle.onlostpointercapture = () => (handle.onpointermove = null);
    };
  }
  window.addEventListener('resize', layout, { signal });
  layout();
}
