const DELAY = 350;

export function installTooltips() {
    const tip = document.createElement("div");
    tip.dataset.tooltip = "";
    Object.assign(tip.style, {
        position: "fixed", zIndex: "100000", pointerEvents: "none", display: "none",
        padding: "3px 7px", maxWidth: "360px", whiteSpace: "pre-wrap",
        fontSize: "12px", fontWeight: "400", lineHeight: "1.4",
        color: "var(--primaryText)", backgroundColor: "var(--decorationBackground)", border: "1px solid var(--primaryBorder)"
    });
    document.body.appendChild(tip);
    let target: Element | null = null;
    let text = "";
    let timer = 0;
    let cursor = false;
    let px = 0, py = 0;

    const place = () => {
        const w = tip.offsetWidth, h = tip.offsetHeight;
        const x = px + 14 + w > window.innerWidth - 4 ? Math.max(4, px - w - 8) : px + 14;
        const y = py + 18 + h > window.innerHeight - 4 ? Math.max(4, py - h - 8) : py + 18;
        tip.style.left = x + "px";
        tip.style.top = y + "px";
    };

    const hide = () => {
        clearTimeout(timer);
        tip.style.display = "none";
        if (target && !target.hasAttribute("title")) target.setAttribute("title", text);
        target = null;
    };

    const show = () => {
        if (!target || !target.isConnected) return hide();
        tip.textContent = text;
        tip.style.display = "block";
        if (cursor) return place();
        const r = target.getBoundingClientRect();
        const w = tip.offsetWidth, h = tip.offsetHeight;
        const x = Math.max(4, Math.min(window.innerWidth - w - 4, r.left + r.width / 2 - w / 2));
        const below = r.bottom + 6;
        const y = below + h > window.innerHeight - 4 ? Math.max(4, r.top - h - 6) : below;
        tip.style.left = x + "px";
        tip.style.top = y + "px";
    };

    document.addEventListener("pointerover", e => {
        const node = e.target as Element | null;
        if (target && node && target.contains(node)) return;
        const el = node?.closest?.("[title]") ?? null;
        hide();
        const t = el?.getAttribute("title");
        if (!el || !t) return;
        target = el;
        text = t;
        cursor = el.hasAttribute("data-tip-cursor");
        px = e.clientX;
        py = e.clientY;
        el.removeAttribute("title");
        const delay = Number(el.getAttribute("data-tip-delay") ?? DELAY);
        if (delay <= 0) show();
        else timer = window.setTimeout(show, delay);
    }, true);

    document.addEventListener("pointermove", e => {
        px = e.clientX;
        py = e.clientY;
        if (cursor && target && tip.style.display === "block") place();
    }, true);

    document.addEventListener("pointerout", e => {
        if (!target) return;
        const to = e.relatedTarget as Node | null;
        if (to && target.contains(to)) return;
        if (e.target instanceof Node && !target.contains(e.target)) return;
        hide();
    }, true);

    for (const name of ["pointerdown", "wheel", "keydown"]) document.addEventListener(name, hide, true);
    window.addEventListener("blur", hide);
}
