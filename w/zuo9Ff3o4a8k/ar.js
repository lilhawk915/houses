// "On your lot": open the house at full size on the ground through an iPad's or iPhone's camera (Apple AR Quick Look).
// Shows only when the house has an AR file (assets/house.usdz, made by tools/export_usdz.py). No app to install.
// The file is locked to full size (allowsContentScaling=0): you can slide and turn the house, not shrink it.
const FILE = "./assets/house.usdz";
const wait = (ok) => new Promise((r) => { const t = setInterval(() => { if (ok()) { clearInterval(t); r(); } }, 120); });
await wait(() => window.__p2w && document.getElementById("toolbar"));
const has = await fetch(FILE, { method: "HEAD" }).then((r) => r.ok).catch(() => false);
if (has) {
  const a = document.createElement("a"); a.rel = "ar"; a.href = FILE + "#allowsContentScaling=0";
  a.appendChild(document.createElement("img"));          // Safari only opens AR straight from a link that holds a picture
  a.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-10px;top:-10px"; document.body.appendChild(a);
  const canAR = a.relList && a.relList.supports && a.relList.supports("ar");
  const btn = document.createElement("button"); btn.id = "btn-ar"; btn.title = "See the house at full size on your lot (iPad or iPhone)";
  btn.innerHTML = "<span>⌗</span>On lot";
  const tb = document.getElementById("toolbar"); tb.insertBefore(btn, document.getElementById("btn-help") || null);
  const tip = document.createElement("div");
  tip.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:calc(max(14px,env(safe-area-inset-bottom)) + 74px);max-width:min(340px,calc(100vw - 24px));background:var(--paper,#fff);color:var(--ink,#222);border-radius:12px;box-shadow:0 4px 20px rgba(0,0,0,.16);padding:12px 14px;z-index:13;font-size:13.5px;line-height:1.4;display:none";
  document.body.appendChild(tip);
  let seen = false;
  btn.onclick = (e) => {
    e.stopPropagation();
    if (!canAR) { tip.innerHTML = "<b>On your lot</b><br>Open this same link on an iPad or iPhone, in Safari, while standing on the lot. The house appears at full size on the ground."; tip.style.display = tip.style.display === "none" ? "block" : "none"; return; }
    if (!seen) {                                         // first tap: how to place it; second tap opens the camera
      tip.innerHTML = "<b>On your lot</b><br>1. Stand at the front of the lot and point the iPad at the ground.<br>2. When the house appears, slide it with one finger and turn it with two.<br>3. Walk in through the front door.<br><br><b>Tap On lot again to start.</b>";
      tip.style.display = "block"; seen = true; return;
    }
    tip.style.display = "none"; a.click();
  };
  addEventListener("pointerdown", (e) => { if (!tip.contains(e.target) && !e.target.closest("#btn-ar")) tip.style.display = "none"; });
  window.__p2w.ar = { file: FILE, supported: !!canAR };
}
