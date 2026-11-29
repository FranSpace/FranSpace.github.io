(() => {
  'use strict';
  const bindings = {
    notes:    { cloth: '#52634d', ink: '#eee6c7', dark: '#28382b', accent: '#d8b87b' },
    research: { cloth: '#243f78', ink: '#f0e8cf', dark: '#192c4d', accent: '#c9af77' },
    projects: { cloth: '#ae4832', ink: '#f3e3bf', dark: '#582e26', accent: '#f0b789' },
    resource: { cloth: '#e1d8bc', ink: '#282c28', dark: '#353a34', accent: '#a13c30' },
    journal:  { cloth: '#b58a43', ink: '#272a22', dark: '#604c31', accent: '#f4dfac' }
  };
  const WIDTH = 320;
  const HEIGHT = 470;
  const PAPER = '#e9e1c8';
  const INK = '#292e26';
  const serif = 'Georgia, Songti SC, Noto Serif CJK SC, SimSun, serif';
  const mono = 'Courier New,monospace';
  const sans = 'Arial,Helvetica,sans-serif';
  const cache = new Map();
  const illustrations = new Map();
  const metrics = document.createElement('canvas').getContext('2d');
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', {granularity:'word'}) : null;
  const escapeXml = value => String(value).replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
    .replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[char]);
  const number = v => Number(v.toFixed(2));
  const path = (d, stroke, sw = 1, more = '') => '<path d="' + d + '" fill="none" stroke="' + stroke + '" stroke-width="' + sw + '" ' + more + '/>';
  const line = (x, y, x2, y2, stroke, sw = 1) => path('M' + number(x) + ' ' + number(y) + 'L' + number(x2) + ' ' + number(y2), stroke, sw);
  const box = (x,y,w,h,fill,stroke='none',sw=1) => '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + sw + '"/>';
  const txt = (x,y,size,content,fill,opts='') => '<text x="' + x + '" y="' + y + '" font-size="' + size + '" fill="' + fill + '" ' + opts + '>' + escapeXml(content) + '</text>';
  const micro = (x,y,s,content,fill,opts='') => txt(x,y,s,content,fill,'font-family="' + mono + '" font-weight="700" letter-spacing=".75" ' + opts);
  const svg = (w,h,inner) => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' + inner + '</svg>';
  const uri = source => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source);
  const circle = (x,y,r,fill,stroke='none',sw=.8) => '<circle cx="' + number(x) + '" cy="' + number(y) + '" r="' + r + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + sw + '"/>';
  const graph = points => points.map((p,i) => (i ? 'L' : 'M') + number(p[0]) + ' ' + number(p[1])).join('');
  const plate = content => '<g font-family="' + sans + '">' + content + '</g>';
  function fittedText(value, x, y, width, height, maxSize, ink, family = serif) {
    if (!value) return '';
    const tokens = segmenter
      ? Array.from(segmenter.segment(value), part => part.segment)
      : value.match(/\s+|[\p{Script=Han}\p{Script=Kana}\p{Script=Hiragana}]|[^\s\p{Script=Han}\p{Script=Kana}\p{Script=Hiragana}]+/gu);
    metrics.font = '100px ' + family;
    const lengths = new Map();
    function ems(text) {
      if (!lengths.has(text)) lengths.set(text, metrics.measureText(text).width / 100);
      return lengths.get(text);
    }
    function wrap(size) {
      const lines = [];
      let line = '';
      for (const token of tokens) {
        const candidate = line + token;
        if (line.trim() && ems(candidate.trim()) * size > width) {
          lines.push(line.trim());
          line = '';
        }
        line += token;
      }
      if (line.trim()) lines.push(line.trim());
      return lines;
    }
    // Measure the actual Latin and CJK fallback faces. Try whole words first, then
    // compress an individual unbroken identifier only if it sets the size limit.
    const longestWord = tokens.reduce((longest, token) => Math.max(longest, ems(token)), 1);
    const upper = Math.min(maxSize, width / Math.min(longestWord, 15));
    function largestFit(maxLines = Infinity) {
      let low = 0, high = upper;
      for (let i = 0; i < 12; i++) {
        const size = (low + high) / 2;
        const count = wrap(size).length;
        if (count <= maxLines && count * size * 1.18 <= height) low = size;
        else high = size;
      }
      return Math.floor(low * 100) / 100;
    }
    let size = largestFit();
    let lines = wrap(size);
    if (lines.length > 1 && ems(lines.at(-1)) * size < width * .52) {
      const compact = largestFit(lines.length - 1);
      if (compact >= size * .82) {
        size = compact;
        lines = wrap(size);
      }
    }
    const fromTo = lines.length === 2 && value.match(/^(从.+?到)(.+)$/u);
    if (fromTo) {
      const phrases = fromTo.slice(1);
      const phraseSize = Math.min(size, width / Math.max(...phrases.map(ems)));
      if (phraseSize >= size * .92) {
        size = Math.floor(phraseSize * 100) / 100;
        lines = phrases;
      }
    }
    const leading = size * 1.18;
    const baseline = y + (height - lines.length * leading) / 2 + size * .94;
    return '<g aria-label="' + escapeXml(value) + '">' + lines.map((line, i) =>
      txt(x, number(baseline + leading * i), size, line, ink, 'font-family="' + family +
        '" textLength="' + number(Math.min(width, ems(line) * size)) + '" lengthAdjust="spacingAndGlyphs"')
    ).join('') + '</g>';
  }
  function sectionLabel(x, y, width, book) {
    return fittedText(book.section.toUpperCase(), x, y, width, 15, 10.5, book.ink, mono);
  }
  function footer(x, y, right, book) {
    return imprint(x, y, book.ink) + fittedText(book.meta, right - 113, y - 1, 113, 14, 10, book.ink, mono);
  }
  function illustration(key, draw) {
    if (!illustrations.has(key)) illustrations.set(key, draw());
    return illustrations.get(key);
  }
  function lattice(x,y,w,h,step,ink,weight=.35) {
    let d = '';
    for (let a = x; a <= x+w; a += step) d += 'M' + a + ' ' + y + 'v' + h;
    for (let a = y; a <= y+h; a += step) d += 'M' + x + ' ' + a + 'h' + w;
    return path(d,ink,weight);
  }
  function imprint(x,y,ink) {
    return '<g transform="translate(' + x + ' ' + y + ')">' +
      path('M0 12V0H11M0 4H8M4 12V7H12',ink,1.25) +
      micro(19,10,8.8,'FRANSPACE',ink) + '</g>';
  }
  function cartography() {
    const width=244,height=145, step=5;
    function terrain(x,y) {
      const peak=(a,b,sx,sy,h)=> h*Math.exp(-((x-a)**2/(2*sx*sx)+(y-b)**2/(2*sy*sy)));
      return peak(69,67,40,30,70)+peak(176,82,40,28,45)+peak(218,-7,50,30,45)
        -peak(117,125,20,35,30)+16*Math.sin(x*.039+y*.055)+7*Math.cos(y*.084-x*.031);
    }
    let contours = '';
    for(let lev=-25;lev<100;lev+=4.5) {
      const segments=[];
      for(let y=0;y<height;y+=step) for(let x=0;x<width;x+=step) {
        const x1=Math.min(width,x+step), y1=Math.min(height,y+step);
        const p=[[x,y],[x1,y],[x1,y1],[x,y1]];
        const v=p.map(([a,b])=>terrain(a,b));
        const hits=[];
        for(let e=0;e<4;e++) {
          const a=e,b=(e+1)%4;
          if((v[a]>=lev)===(v[b]>=lev)) continue;
          const t=(lev-v[a])/(v[b]-v[a]);
          hits.push([p[a][0]+t*(p[b][0]-p[a][0]),p[a][1]+t*(p[b][1]-p[a][1])]);
        }
        for(let i=0;i+1<hits.length;i+=2) segments.push(graph(hits.slice(i,i+2)));
      }
      const major = Math.round((lev+25)/4.5)%4===0;
      contours += path(segments.join(''),major?'#566343':'#7f8867',major?1.05:.62);
    }
    return box(0,0,width,height,'#e2dcbf') + lattice(0,0,width,height,24.4,'#a4aa8c',.4) + contours
      + path('M33 137C62 115 61 101 98 98S98 83 137 77S161 52 185 39S208 40 224 16','#a34b34',1.1,'stroke-dasharray="3 2"')
      + path('M14 132h27m-27 -2v4m13 -4v4m14 -4v4','#44513c',.8)
      + box(218,117,18,19,'#e2dcbf')
      + path('M227 118l-3.5 12 3.5-2 3.5 2z','#45543d',.8)
      + micro(226.7,136,4,'N','#45543d','text-anchor="middle"');
  }
  function notes(b) {
    return plate(box(19,19,282,432,'none','#c9c49f',.7) + box(23,23,274,424,'none','#b0af8d',.45)
      + sectionLabel(36,34,242,b) + line(36,58,284,58,b.ink,.6)
      + fittedText(b.title,35,66,248,110,63,b.ink)
      + box(34,189,252,182,'#2f3c2a') + box(33,187,252,182,PAPER)
      + '<g transform="translate(37 192)">' + illustration('contours', cartography) + '</g>'
      + line(38,344,280,344,'#666c56',.7) + micro(40,358,6.4,'TOPOGRAPHICAL STUDY',INK)
      + micro(279,358,6.4,'FIG. I',INK,'text-anchor="end"')
      + footer(37,411,282,b));
  }
  function wave() {
    const proj=(u,v)=>{
      const z=25*(1-.14*v)*Math.sin((u+.05)*Math.PI*2.0)*Math.cos((v-.25)*Math.PI*.72);
      return [147+(u-.5)*195+(v-.5)*66,110+(v-.5)*65-(u-.5)*29-z];
    };
    let mesh='';
    for(let j=0;j<=20;j++) {
      const points=Array.from({length:49},(_,i)=>proj(i/48,j/20));
      mesh+=path(graph(points),'#e7d9b3',j%5===0?1.15:.67);
    }
    for(let i=0;i<=33;i++) {
      const points=Array.from({length:25},(_,j)=>proj(i/33,j/24));
      mesh+=path(graph(points),'#decfa6',i%5===0?1.06:.58);
    }
    return path('M23 144l184-28 60 34-184 31zM23 144v-38M83 181v-40M267 150v-41',
        '#a69f8e',.65,'stroke-dasharray="2.5 2"')
      + mesh + micro(84,194,6,'O','#e0d5b5') + micro(268,156,6,'X','#e0d5b5')
      + micro(14,147,6,'Y','#e0d5b5') + micro(16,101,6,'Z','#e0d5b5');
  }
  function research(b) {
    return plate(sectionLabel(33,26,246,b) + line(32,50,289,50,b.accent,.75)
      + fittedText(b.title,31,68,258,120,66,b.ink)
      + '<g transform="translate(11 158)">' + illustration('wave', wave) + '</g>'
      + line(34,369,285,369,b.accent,.7)
      + micro(34,385,7,'PLATE II',b.ink) + micro(286,385,7,'MODAL SURFACE',b.ink,'text-anchor="end"')
      + footer(33,424,287,b));
  }
  function truss() {
    const ink='#542f24', light='#e9cca2', legs='#955944';
    let beams='';
    for(const [dx,dy,col] of [[11,-9,legs],[0,0,ink]]) {
      const x=6+dx,y=85+dy;
      let top=[], bottom=[];
      for(let i=0;i<=10;i++) {
        const rise=7 + 39*Math.sin(i*Math.PI/10);
        top.push([x+22*i,y-rise]); bottom.push([x+22*i,y]);
      }
      const poly=graph(top) + graph(bottom);
      beams+=path(poly,col,2.4);
      for(let i=0;i<=10;i++) {
        beams+=line(...top[i],...bottom[i],col,1.75);
        if(i<10) beams+=line(...(i<5?bottom[i]:top[i]),...(i<5?top[i+1]:bottom[i+1]),col,1.65);
        if(!dx) {
          beams+=line(...top[i],top[i][0]+11,top[i][1]-9,legs,1.1);
          beams+=circle(...top[i],1.5,light,col,.65)+circle(...bottom[i],1.5,light,col,.65);
        }
      }
    }
    let piers=path('M0 87h233M3 90h228',ink,1.8);
    for(const x of [9,118,224]) {
      piers+=path('M'+(x-5)+' 91h10l3 24h-16z',ink,1.05);
      for(let j=0;j<6;j++) piers+=line(x-5,95+j*3,x+4.5,92+j*3,legs,.55);
    }
    return beams+piers
      + path('M6 122v13m220-13v13M6 129h220m-220 0 5-2m215 2-5-2',ink,.8)
      + box(98,125,36,9,light) + micro(116,132,6.2,'SPAN L',ink,'text-anchor="middle"');
  }
  function projects(b) {
    return plate(box(22,21,275,39,'none',b.ink,.8) + sectionLabel(34,33,248,b)
      + fittedText(b.title,26,65,268,93,68,b.ink)
      + box(23,167,274,195,'#783a2e') + box(22,165,274,195,'#e9cca2')
      + box(28,171,262,183,'none','#926e51',.7)
      + micro(37,188,7,'STRUCTURAL STUDY','#542f24')
      + '<g transform="translate(40 197)">' + illustration('bridge', truss) + '</g>'
      + line(37,341,282,341,'#875e46',.6)
      + micro(37,350,5.5,'THROUGH TRUSS  /  ELEVATION','#542f24')
      + line(24,397,296,397,b.ink,.7)
      + footer(26,422,294,b));
  }
  function profiles() {
    const d=[
      'M-15-16h30v5H3v22h12v5h-30v-5h12v-22h-12z',
      'M-13-15h28v5H-8v20h23v5h-28z',
      'M-13-16h5v27h23v5h-28z',
      'M-16-15h32v5H3v27h-6v-27h-13z',
      'M-14-14h28v28h-28zM-9-9v18H9V-9z',
      'M-14 15v-29H0v5h-9v24zM0-14h5v25h9v5H0z'
    ];
    let out='';
    d.forEach((shape,i)=>{
      const col=i%3,row=Math.floor(i/3),x=37+col*71,y=40+row*75;
      out+=path('M'+(x-23)+' '+y+'h46M'+x+' '+(y-23)+'v46','#817e6a',.55,'stroke-dasharray="3 2"')
        + '<path transform="translate('+x+' '+y+')" d="'+shape+'" fill="#44483b" fill-rule="evenodd"/>'
        + micro(x,y+28,5.8,['I','U','L','T','□','Z'][i],'#414339','text-anchor="middle"');
    });
    return out;
  }
  function resource(b) {
    return plate(box(0,0,40,470,b.dark)+box(40,0,1,470,'#797866')
      + sectionLabel(56,30,232,b)+line(56,54,290,54,b.ink,.85)
      + fittedText(b.title,54,65,238,115,56,b.ink)
      + '<g transform="translate(56 191)">'+box(0,0,214,151,'none',b.ink,1)
      +line(71,0,71,151,b.ink,.6)+line(142,0,142,151,b.ink,.6)+line(0,75.5,214,75.5,b.ink,.6)
      +illustration('profiles', profiles)+'</g>' + micro(56,360,6.8,'A TABLE OF SECTIONS',b.ink)
      + box(56,388,234,1.4,b.accent)+footer(55,421,289,b));
  }
  function landscape() {
    const w=248,h=122, shades=['#afaa81','#8d9571','#64765b','#435642','#344537'];
    let terrain=circle(178,33,15,'#af6949')+path('M4 80h238','#969773',.55);
    const wave=(x,k)=>30+k*16 + (9+k)*Math.sin(x*.022+k*1.05)
        + (5+k*.5)*Math.sin(x*.047+k*.75) + 2.8*Math.sin(x*.092+k);
    for(let k=0;k<5;k++){
      const top=Array.from({length:125},(_,i)=>[i*2,number(wave(i*2,k))]);
      const d=graph(top)+'L'+w+' '+h+'H0Z';
      terrain+= '<path d="'+d+'" fill="'+shades[k]+'"/>';
      for(let i=2;i<w;i+=3.1) {
        const y=wave(i,k)+1.5, len=1.7+3*(1+.9*Math.sin(i*.26+k*.8));
        terrain+=line(i,y,i-len*.85,y+len,'#d8cd9e',.44);
      }
    }
    return terrain;
  }
  function journal(b) {
    return plate(box(20,20,280,430,'none','#775f3e',.8)
      +sectionLabel(36,35,246,b)
      +line(36,61,284,61,b.ink,.75)
      +fittedText(b.title,36,70,247,110,61,b.ink)
      +box(32,193,256,170,'#7c663d')+box(31,191,256,170,'#e7d8aa')
      +'<g transform="translate(35 195)">'+illustration('landscape', landscape)+'</g>'
      +line(39,334,278,334,'#716b50',.65)
      +micro(40,348,6.7,'LANDSCAPE STUDY',b.ink)+micro(277,348,6.7,'PL. V',b.ink,'text-anchor="end"')
      +footer(37,412,283,b));
  }
  const covers={notes,research,projects,resource,journal};
  function spine(id,b) {
    const w=65, fg=b.ink, dark=b.dark;
    const stamp = (y,fill,ink,h=32) => box(7,y,w-14,h,fill) + box(9,y+2,w-18,h-4,'none',ink,.5)
      + micro(w/2,y+h/2+3,10,b.serial,ink,'text-anchor="middle"');
    const spineTitle=(y,fill,size)=>'<g transform="translate(0 '+y+') rotate(-90)">'+
      fittedText(b.title,0,8,y-84,49,size,fill)+'</g>';
    const sign=(ink,y)=>micro(32,y,8,'FRAN',ink,'text-anchor="middle"')+micro(32,y+10,8,'SPACE',ink,'text-anchor="middle"');
    const bars=(y,col)=>line(7,y,58,y,col,.7)+line(7,y+3,58,y+3,col,.45);
    let content='';
    if(id==='notes') content = stamp(22,PAPER,dark,36)+bars(78,b.accent)+spineTitle(367,fg,43)
      +bars(385,b.accent)+sign(fg,416)+bars(448,b.accent);
    if(id==='research') content = bars(19,b.accent)+micro(32,50,12,b.serial,b.accent,'text-anchor="middle"')+bars(69,b.accent)
      +spineTitle(355,fg,40)+box(0,370,w,96,'#192f5d')+bars(376,b.accent)+sign(fg,408)
      +fittedText(b.section.toUpperCase(),7,439,51,13,8,b.accent,mono);
    if(id==='projects') content = box(0,18,w,56,'#e3c9a5')+bars(25,dark)+micro(32,52,15,b.serial,dark,'text-anchor="middle"')
      +bars(66,dark)+spineTitle(360,fg,42)+bars(378,fg)+sign(fg,411)+bars(448,fg);
    if(id==='resource') content = box(0,0,w,470,b.dark)+box(4,25,w-8,320,PAPER)
      +box(7,29,w-14,312,'none',b.ink,.6)+micro(32,56,10,b.serial,b.ink,'text-anchor="middle"')
      +line(14,67,51,67,b.ink,.65)+spineTitle(325,b.ink,39)+bars(365,'#c5b995')
      +sign(PAPER,411)+bars(448,'#c5b995');
    if(id==='journal') content = bars(24,dark)+micro(32,54,13,b.serial,dark,'text-anchor="middle"')+bars(73,dark)
      +spineTitle(354,b.ink,43)+bars(376,dark)+sign(b.ink,422);
    return svg(w,HEIGHT,content);
  }
  function art(id,b) {
    const key=JSON.stringify([id,b.serial,b.title,b.section,b.meta]);
    if(cache.has(key)) return cache.get(key);
    const result={spine:uri(spine(id,b)),cover:uri(svg(WIDTH,HEIGHT,covers[id](b)))};
    cache.set(key,result);
    return result;
  }
  function makeFace(side,id,b,source) {
    const face=document.createElement('span');
    face.className='face '+side+' volume-'+id;
    face.setAttribute('aria-hidden','true');
    face.style.setProperty('--cloth',b.cloth);
    const surface=document.createElement('span');
    surface.className='volume-surface';
    const print=document.createElement('img');
    print.className='volume-print';
    print.alt='';
    print.draggable=false;
    print.src=source;
    surface.append(print);
    face.append(surface);
    return face;
  }
  function bindingFor(item) {
    const slug=String(item.slug || item.id || item.to || item.title).toLowerCase();
    if (/pinn|phase-field|modal|wave/.test(slug)) return 'research';
    if (/strain|continuum|contour/.test(slug)) return 'notes';
    if (/hyperelastic|material|constitutive|tensor/.test(slug)) return 'resource';
    if (/numerical|verification|workbench/.test(slug)) return 'projects';
    if (/journal/i.test(item.section)) return 'journal';
    let hash=0;
    for (const char of slug) hash=(Math.imul(hash,31)+char.codePointAt(0))>>>0;
    const choices=Object.keys(bindings);
    return choices[hash % choices.length];
  }
  window.createVolumeFaces=function(item,index){
    const id=bindingFor(item);
    const b={...bindings[id], title:String(item.title || '').trim(), section:String(item.section || '').trim(),
      meta:String(item.meta || '').trim(), serial:String(index+1).padStart(2,'0')};
    const graphics=art(id,b);
    const edge=document.createElement('span');
    edge.className='face edge volume-edges';
    edge.setAttribute('aria-hidden','true');
    edge.style.setProperty('--cloth',b.cloth);
    const fore=document.createElement('i'), head=document.createElement('i');
    fore.className='volume-fore-edge'; head.className='volume-head-edge';
    edge.append(fore,head);
    return {spine:makeFace('sp',id,b,graphics.spine),cover:makeFace('cv',id,b,graphics.cover),edge};
  };
})();
