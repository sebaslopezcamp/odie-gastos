// Deslizar una fila hacia la izquierda para mostrar sus botones (Editar / Borrar), como en las apps de iOS.
// Estructura esperada: <div class="swipe" data-w="152"><div class="swipe-actions">…</div><a class="swipe-fg">…</a></div>
export function initSwipe() {
  let cur = null;       // gesto en curso
  let open = null;      // fila abierta
  let block = false;    // evita que el "clic" del final del gesto abra la fila
  let openY = 0;        // posición del scroll cuando se abrió la fila

  const setX = (fg, x) => { fg.style.transform = x ? `translateX(${x}px)` : ''; };
  const close = (w) => {
    if (!w) return;
    w.classList.remove('open', 'dragging');
    setX(w.querySelector('.swipe-fg'), 0);
    if (open === w) open = null;
  };

  document.addEventListener('pointerdown', (e) => {
    const wrap = e.target.closest?.('.swipe');
    if (open && open !== wrap) close(open);
    if (!wrap || e.target.closest('.swipe-actions')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const w = Number(wrap.dataset.w) || 152;
    cur = { wrap, fg: wrap.querySelector('.swipe-fg'), id: e.pointerId, x0: e.clientX, y0: e.clientY, w, base: wrap.classList.contains('open') ? -w : 0, drag: false, last: null, t0: e.timeStamp, tl: e.timeStamp, xl: e.clientX, v: 0 };
  }, true);

  document.addEventListener('pointermove', (e) => {
    if (!cur || e.pointerId !== cur.id) return;
    const dx = e.clientX - cur.x0, dy = e.clientY - cur.y0;
    if (!cur.drag) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx) * 1.3) { cur = null; return; } // es scroll vertical
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy) * 0.8) return;
      cur.drag = true;
      cur.wrap.classList.add('dragging');
      try { cur.fg.setPointerCapture(e.pointerId); } catch { /* sin captura */ }
    }
    const dt = e.timeStamp - cur.tl;
    if (dt > 0) cur.v = (e.clientX - cur.xl) / dt; // velocidad horizontal (px/ms)
    cur.tl = e.timeStamp; cur.xl = e.clientX;
    cur.last = Math.max(-cur.w, Math.min(0, cur.base + dx));
    setX(cur.fg, cur.last);
  });

  const end = (e) => {
    if (!cur || e.pointerId !== cur.id) return;
    const c = cur; cur = null;
    if (!c.drag) return;
    c.wrap.classList.remove('dragging');
    const x = c.last ?? c.base;
    // Se queda abierta si pasó de un tercio, o si fue un deslizón rápido hacia la izquierda; se cierra con un deslizón rápido a la derecha
    const stay = c.v < -0.4 ? true : c.v > 0.4 ? false : x < -c.w / 3;
    if (stay) { c.wrap.classList.add('open'); setX(c.fg, -c.w); open = c.wrap; openY = window.scrollY; } else { close(c.wrap); }
    block = true; setTimeout(() => { block = false; }, 350);
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);

  // Si acabas de deslizar, o la fila está abierta, tocarla no debe abrir el movimiento
  document.addEventListener('click', (e) => {
    const fg = e.target.closest?.('.swipe-fg');
    if (block || (fg && fg.parentElement.classList.contains('open'))) {
      e.preventDefault(); e.stopPropagation();
      if (fg && !block) close(fg.parentElement);
    }
  }, true);

  // Se cierra si la pantalla se desplaza de verdad (no por un temblor de unos pocos píxeles)
  document.addEventListener('scroll', (e) => {
    if (open && e.target === document && Math.abs(window.scrollY - openY) > 30) close(open);
  }, { passive: true, capture: true });
  window.addEventListener('hashchange', () => { open = null; });
}
