// Escena animada en 2D (modo "sin AR" y vistas del holograma)
export function montarEscena(cont, e, { holograma = false } = {}) {
  cont.classList.add('esc2d');
  cont.innerHTML = `
    <div class="rayos"></div><div class="halo"></div>
    ${holograma ? '' : '<div class="arco"></div>'}
    <div class="figs">${e.figuras.map((f, i) => `<img src="${f}" class="f f${i}" alt="">`).join('')}</div>
    <div class="suelo"></div>`;
  const figs = cont.querySelectorAll('.f');
  const tl = gsap.timeline();
  tl.from(cont.querySelector('.halo'), { scale: 0, opacity: 0, duration: 1, ease: 'expo.out' })
    .from(cont.querySelector('.rayos'), { opacity: 0, duration: 1.2 }, 0)
    .from(figs, { y: 120, scale: .3, opacity: 0, duration: 1.1, stagger: .2, ease: 'back.out(1.7)' }, .2);
  figs.forEach((f, i) => {
    gsap.to(f, { y: -10 - i * 3, duration: 1.3 + i * .25, yoyo: true, repeat: -1, ease: 'sine.inOut', delay: 1.4 });
    gsap.to(f, { rotation: i % 2 ? 3 : -3, duration: 1.7 + i * .3, yoyo: true, repeat: -1, ease: 'sine.inOut', delay: 1.4 });
  });
  gsap.to(cont.querySelector('.rayos'), { rotation: 360, duration: 40, repeat: -1, ease: 'none' });
  gsap.to(cont.querySelector('.halo'), { scale: 1.08, duration: 1.8, yoyo: true, repeat: -1, ease: 'sine.inOut' });
  return tl;
}

export const CSS_ESCENA = `
.esc2d{position:relative;overflow:hidden}
.esc2d .rayos{position:absolute;left:50%;top:52%;width:150%;aspect-ratio:1;translate:-50% -50%;background:repeating-conic-gradient(rgba(242,183,5,.16) 0 6deg,transparent 6deg 22.5deg);mask:radial-gradient(circle,#000 20%,transparent 65%);-webkit-mask:radial-gradient(circle,#000 20%,transparent 65%)}
.esc2d .halo{position:absolute;left:50%;top:55%;width:85%;aspect-ratio:1;translate:-50% -50%;background:radial-gradient(circle,rgba(255,214,90,.55),rgba(242,183,5,.18) 40%,transparent 70%);border-radius:50%}
.esc2d .arco{position:absolute;inset:6% 7% 10%;border:10px solid transparent;border-image:repeating-linear-gradient(90deg,#E10A0A 0 22px,#F2B705 22px 30px,#E10A0A 30px 52px,#00976E 52px 60px) 10;border-radius:0;box-shadow:inset 0 0 40px rgba(242,183,5,.25)}
.esc2d .figs{position:absolute;inset:0;display:flex;align-items:flex-end;justify-content:center;padding-bottom:14%}
.esc2d .f{height:min(46%,52vw);margin:0 -2%;filter:drop-shadow(0 10px 14px rgba(0,0,0,.55)) drop-shadow(0 0 18px rgba(242,183,5,.35));transform-origin:50% 100%}
.esc2d .f1{order:-1;height:min(38%,38vw)}.esc2d .f0{z-index:2;height:min(50%,46vw)}.esc2d .f2{height:min(38%,38vw)}
.esc2d .suelo{position:absolute;left:15%;right:15%;bottom:11%;height:6%;background:radial-gradient(ellipse,rgba(120,60,0,.25),transparent 70%)}
`;
