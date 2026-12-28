export function animateCardOpen(dialog, from) {
  if (!from || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const to = dialog.getBoundingClientRect();
  const x = from.left + from.width / 2 - to.left - to.width / 2;
  const y = from.top + from.height / 2 - to.top - to.height / 2;
  const scale = Math.min(from.width / to.width, from.height / to.height, 1);
  return dialog.animate([
    { transform: `translate(${x}px, ${y}px) perspective(1400px) rotateY(-360deg) scale(${scale})`, opacity: .78 },
    { transform: 'translate(0px, 0px) perspective(1400px) rotateY(0deg) scale(1)', opacity: 1 },
  ], { duration: 640, easing: 'cubic-bezier(.2, .6, .3, 1)' });
}
