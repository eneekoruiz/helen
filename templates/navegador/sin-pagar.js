// Runs in every page Helen's browser opens, before the page's own scripts. Whatever the agent decides, the
// buttons that buy, pay or close an account do nothing here. The owner pays from his own browser.
(() => {
  const FORBIDDEN =
    /\b(?:pagar|tramitar|(?:finalizar|confirmar|realizar|hacer|completar)\s+(?:la\s+|el\s+|mi\s+)?(?:compra|pedido|pago|reserva)|comprar\s+(?:ahora|ya)|suscribir(?:me|se)|(?:eliminar|borrar|cerrar)\s+(?:la\s+|mi\s+)?cuenta|check\s?out|place\s+(?:your\s+)?order|(?:buy|pay|order|subscribe)\s+now|complete\s+(?:purchase|order)|confirm\s+(?:purchase|order|payment)|delete\s+(?:my\s+)?account)\b/i;
  const CONTROL =
    'button, a, input[type="submit"], input[type="button"], input[type="image"], [role="button"], [role="link"]';
  const words = (node) =>
    [
      node.innerText,
      node.value,
      node.getAttribute("aria-label"),
      node.title,
      node.alt,
    ]
      .filter((text) => typeof text === "string")
      .join(" ")
      .replace(/\s+/g, " ")
      .slice(0, 300);
  const blocked = (event) => {
    const path = event.composedPath();
    const control =
      event.type === "submit"
        ? (event.submitter ?? null)
        : path.find((node) => node instanceof Element && node.matches(CONTROL));
    if (!control || !FORBIDDEN.test(words(control))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    console.warn(
      `Helen no puede pulsar «${words(control).trim()}»: eso lo hace el dueño.`,
    );
  };
  for (const type of [
    "pointerdown",
    "mousedown",
    "pointerup",
    "mouseup",
    "touchstart",
    "touchend",
    "click",
    "submit",
  ])
    window.addEventListener(type, blocked, { capture: true, passive: false });
})();
