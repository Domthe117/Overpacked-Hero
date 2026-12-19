// Controller support for the desktop build. The browser game is keyboard/
// mouse driven, so this maps an Xbox-style pad onto the game's own keys and
// adds a stick-driven cursor for menus/backpack. Injected into the page so
// the game receives real keyboard/mouse events.
const script = `
(() => {
  if (window.__ohPad) return; window.__ohPad = true;
  const cursor = document.createElement('div');
  cursor.style.cssText = 'position:fixed;width:22px;height:22px;border:2px solid #ffb02e;border-radius:50%;pointer-events:none;z-index:99999;display:none;box-shadow:0 0 12px #ffb02e';
  let cx = innerWidth/2, cy = innerHeight/2, cursorOn = false;
  addEventListener('DOMContentLoaded', () => document.body.appendChild(cursor));
  const key = (k, type='keydown') => dispatchEvent(new KeyboardEvent(type, {key:k, code:k.length===1?'Key'+k.toUpperCase():k, bubbles:true}));
  const tap = (k) => { key(k); setTimeout(() => key(k,'keyup'), 60); };
  // Xbox standard mapping -> game keys
  const MAP = {0:'__click',1:'Escape',2:'q',3:'r',4:'a',5:'d',6:'f',7:'t',8:'g',9:'Escape',12:'ArrowUp',13:'ArrowDown',14:'ArrowLeft',15:'ArrowRight'};
  const SKILLS = ['w','e','s','z','x','c','v','b','n'];
  let prev = [], skillIdx = 0, lastSkill = 0;
  function frame() {
    const gp = [...(navigator.getGamepads?.() || [])].find(Boolean);
    if (gp) {
      const ax = gp.axes[0]||0, ay = gp.axes[1]||0;
      if (Math.abs(ax) > .18 || Math.abs(ay) > .18) {
        cursorOn = true; cursor.style.display = 'block';
        cx = Math.max(0, Math.min(innerWidth, cx + ax*22));
        cy = Math.max(0, Math.min(innerHeight, cy + ay*22));
        cursor.style.left = (cx-11)+'px'; cursor.style.top = (cy-11)+'px';
      }
      gp.buttons.forEach((b, i) => {
        const was = prev[i]; prev[i] = b.pressed;
        if (!b.pressed || was) return;
        if (i === 10) { // left stick click: cycle manual skill keys
          tap(SKILLS[skillIdx++ % SKILLS.length]); return;
        }
        const m = MAP[i]; if (!m) return;
        if (m === '__click') {
          const el = document.elementFromPoint(cx, cy);
          if (el) { el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:cx,clientY:cy}));
                    el.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,clientX:cx,clientY:cy}));
                    el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:cx,clientY:cy}));
                    el.click?.(); }
        } else tap(m);
      });
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();`;
window.addEventListener("DOMContentLoaded", () => {
  const s = document.createElement("script");
  s.textContent = script;
  document.documentElement.appendChild(s);
  s.remove();
});
