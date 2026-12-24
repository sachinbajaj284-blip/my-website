// Site-wide search rides along here because this file is already on nearly
// every page. It runs before, and independently of, the animation checks below.
(function(){
  if(window.lumeSiteSearch||!document.currentScript)return;
  var s=document.createElement("script");
  s.src=new URL("site-search.js",document.currentScript.src).href;
  document.head.appendChild(s);
})();
(function(){
  "use strict";
  if(!("IntersectionObserver" in window))return;
  if(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  function initBar(){
    if(document.getElementById("scrollProgress"))return;
    var bar=document.createElement("div");
    bar.className="sa-progress";
    document.body.appendChild(bar);
    var ticking=false;
    function upd(){
      var h=document.documentElement.scrollHeight-window.innerHeight;
      bar.style.transform="scaleX("+(h>0?Math.min(1,window.scrollY/h):0)+")";
      ticking=false;
    }
    window.addEventListener("scroll",function(){if(!ticking){ticking=true;requestAnimationFrame(upd);}},{passive:true});
    window.addEventListener("resize",upd);
    upd();
  }
  function init(){
    initBar();
    var sel="h2,.card,.faq-item,.stat,.step,.cred,.cta-box,.panel,.tp-card,.price-card,.ftl-card,.tool-card,.related a";
    var els=document.querySelectorAll(sel);
    if(!els.length)return;
    var fold=window.innerHeight*.88;
    var obs=new IntersectionObserver(function(entries){
      entries.forEach(function(en){
        if(en.isIntersecting){en.target.classList.add("sa-in");obs.unobserve(en.target);}
      });
    },{threshold:.06,rootMargin:"0px 0px -6% 0px"});
    var groups=new Map();
    els.forEach(function(el){
      if(el.closest(".sa-reveal"))return;
      // Opt-out for sections that run their own entrance animation; without
      // it the shared reveal also fades and underlines their headings.
      if(el.closest("[data-no-sa]"))return;
      var r=el.getBoundingClientRect();
      // never hide content already on screen or not rendered (display:none)
      if(r.top<=fold||r.height===0)return;
      var idx=groups.get(el.parentElement)||0;
      groups.set(el.parentElement,idx+1);
      el.classList.add("sa-reveal");
      if(el.tagName==="H2"){
        el.classList.add("sa-line");
        if(getComputedStyle(el).textAlign!=="center")el.classList.add("sa-line-left");
      }
      el.style.transitionDelay=(Math.min(idx,6)*.07).toFixed(2)+"s";
      obs.observe(el);
    });
    var counters=document.querySelectorAll("[data-count]");
    if(counters.length&&!document.body.classList.contains("js-ready")){
      var cObs=new IntersectionObserver(function(entries){
        entries.forEach(function(en){
          if(!en.isIntersecting)return;
          cObs.unobserve(en.target);
          var el=en.target,target=parseFloat(el.getAttribute("data-count"));
          if(isNaN(target))return;
          var dec=parseInt(el.getAttribute("data-decimals")||"0",10);
          var suf=el.hasAttribute("data-suffix")?el.getAttribute("data-suffix"):"+";
          var n=0,step=target/Math.ceil(2200/32);
          var iv=setInterval(function(){
            n+=step;
            if(n>=target){clearInterval(iv);el.textContent=target.toFixed(dec)+suf;}
            else el.textContent=n.toFixed(dec)+suf;
          },32);
        });
      },{threshold:.4});
      counters.forEach(function(el){cObs.observe(el);});
    }
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);
  else init();
})();
