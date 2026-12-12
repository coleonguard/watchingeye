// Lumen Docs: a small responsive documentation site in three locales (en, de, ar/RTL), dark theme.
// Plain Node http, no dependencies. Planted bugs are listed in ../PLANTED.md and marked "PLANTED" below.
import { createServer } from 'node:http';

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const port = Number(arg('--port', '4600'));

const T = {
  en: {
    site: 'Lumen Docs', home: 'Home', docs: 'Guide', api: 'API', changelog: 'Changelog', search: 'Search', menu: 'Menu',
    heroTitle: 'Documentation that keeps up with your code',
    heroLead: 'Lumen builds a searchable, versioned documentation site from the Markdown already in your repository.',
    start: 'Get started', quick: ['Install', 'Configure', 'Deploy', 'Migrate', 'Troubleshoot'],
    features: [['Fast search', 'A full-text index that is built at compile time and loads in under 50 ms.'],
      ['Offline mode', 'Every page is cached by a service worker, so readers keep working on a train.'],
      ['Versioned docs', 'Each release tag gets its own copy of the docs, with a version picker.']],
    guideTitle: 'Getting started', onThisPage: 'On this page',
    sections: [['install', 'Installation'], ['configure', 'Configuration'], ['deploy', 'Deployment'], ['themes', 'Themes and branding']],
    p1: 'Install the command-line tool with your package manager. It needs Node 20 or later and works on macOS, Linux and Windows.',
    p2: 'Configuration lives in a single lumen.config.json file at the root of your repository. Every option has a sensible default, so an empty file is a valid configuration.',
    p3: 'Lumen writes a static folder that any web server can host. Point your CI at the build command and upload the folder on every merge to the main branch.',
    p4: 'Colours, fonts and the logo are set in the theme block. Keep the contrast of body text at 4.5:1 or better against the background.',
    callout: 'Lumen never uploads your source code. The build runs entirely on your machine or in your own CI, and the search index is generated locally from the rendered pages.',
    side: ['Introduction', 'Getting started', 'Configuration reference for large monorepos', 'Deploying to static hosts', 'Migrating from v1'],
    apiTitle: 'API reference', apiLead: 'The Node API mirrors the command-line tool. Every function returns a promise.',
    cols: ['Function', 'Signature', 'Returns'],
    fns: [['build', 'build(options?: BuildOptions): Promise<BuildResult>', 'BuildResult'],
      ['createIndex', 'createIndex(pages: Page[], options: IndexOptions & { stemming?: boolean }): Promise<SearchIndex>', 'SearchIndex'],
      ['serve', 'serve(dir: string, port?: number): Server', 'Server']],
    clTitle: 'Changelog', legacy: 'Older releases (v1 archive)',
    releases: [['2.4.0', 'Search results now highlight the matched words. Faster incremental builds for large sites.'],
      ['2.3.0', 'Right-to-left locales are supported. The sidebar remembers which sections were open.'],
      ['2.2.1', 'Fixed a crash when a page had no headings. Checksum: sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08']],
    searchTitle: 'Search the docs', searchLabel: 'Search', searchPh: 'Type to filter pages', noResults: 'No pages match.',
    nfTitle: 'Page not found', nfText: 'The page you asked for does not exist. It may have moved in the last release.', back: 'Back to the home page',
  },
  de: {
    site: 'Lumen Docs', home: 'Start', docs: 'Leitfaden', api: 'API', changelog: 'Änderungsprotokoll', search: 'Suche', menu: 'Menü',
    heroTitle: 'Dokumentation, die mit Ihrem Code Schritt hält',
    heroLead: 'Lumen erstellt aus dem Markdown in Ihrem Repository eine durchsuchbare, versionierte Dokumentationswebsite.',
    start: 'Loslegen', quick: ['Installation', 'Konfiguration', 'Bereitstellung', 'Migration', 'Fehlerbehebung'],
    features: [['Volltextsuchindexierung', 'Ein Volltextindex, der beim Kompilieren erstellt wird und in unter 50 ms lädt.'],
      ['Offlinedokumentationsmodus', 'Jede Seite wird von einem Service Worker zwischengespeichert, so können Leser auch im Zug weiterarbeiten.'],
      ['Versionsverwaltungsunterstützung', 'Jedes Release-Tag erhält eine eigene Kopie der Dokumentation mit Versionsauswahl.']],
    guideTitle: 'Erste Schritte', onThisPage: 'Auf dieser Seite',
    sections: [['install', 'Installation'], ['configure', 'Konfiguration'], ['deploy', 'Bereitstellung'], ['themes', 'Designs und Markengestaltung']],
    p1: 'Installieren Sie das Kommandozeilenwerkzeug mit Ihrem Paketmanager. Es benötigt Node 20 oder neuer und läuft unter macOS, Linux und Windows.',
    p2: 'Die Konfiguration liegt in einer einzigen Datei lumen.config.json im Stammverzeichnis Ihres Repositorys. Jede Option hat einen sinnvollen Standardwert, daher ist auch eine leere Datei eine gültige Konfiguration.',
    p3: 'Lumen schreibt einen statischen Ordner, den jeder Webserver ausliefern kann. Richten Sie Ihre CI auf den Build-Befehl aus und laden Sie den Ordner bei jedem Merge hoch.',
    p4: 'Farben, Schriftarten und das Logo werden im Theme-Block festgelegt. Halten Sie den Kontrast des Fließtexts bei mindestens 4,5:1.',
    callout: 'Lumen lädt niemals Ihren Quellcode hoch. Der Build läuft vollständig auf Ihrem Rechner oder in Ihrer eigenen CI, und der Suchindex wird lokal aus den gerenderten Seiten erzeugt.',
    side: ['Einführung', 'Erste Schritte', 'Konfigurationsreferenz für große Monorepositorys', 'Bereitstellung auf statischen Hosts', 'Migration von v1'],
    apiTitle: 'API-Referenz', apiLead: 'Die Node-API entspricht dem Kommandozeilenwerkzeug. Jede Funktion gibt ein Promise zurück.',
    cols: ['Funktion', 'Signatur', 'Rückgabewert'],
    fns: [['build', 'build(options?: BuildOptions): Promise<BuildResult>', 'BuildResult'],
      ['createIndex', 'createIndex(pages: Page[], options: IndexOptions & { stemming?: boolean }): Promise<SearchIndex>', 'SearchIndex'],
      ['serve', 'serve(dir: string, port?: number): Server', 'Server']],
    clTitle: 'Änderungsprotokoll', legacy: 'Ältere Versionen (v1-Archiv)',
    releases: [['2.4.0', 'Suchergebnisse heben jetzt die gefundenen Wörter hervor. Schnellere inkrementelle Builds für große Websites.'],
      ['2.3.0', 'Rechts-nach-links-Sprachen werden unterstützt. Die Seitenleiste merkt sich geöffnete Abschnitte.'],
      ['2.2.1', 'Absturz bei Seiten ohne Überschriften behoben. Prüfsumme: sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08']],
    // PLANTED (expected miss M3): untranslated placeholder shows the raw message key.
    searchTitle: 'Dokumentation durchsuchen', searchLabel: 'Suche', searchPh: 'search.placeholder', noResults: 'Keine passenden Seiten.',
    nfTitle: 'Seite nicht gefunden', nfText: 'Die angeforderte Seite existiert nicht. Vielleicht wurde sie im letzten Release verschoben.', back: 'Zurück zur Startseite',
  },
  ar: {
    site: 'Lumen Docs', home: 'الرئيسية', docs: 'الدليل', api: 'الواجهة البرمجية', changelog: 'سجل التغييرات', search: 'بحث', menu: 'القائمة',
    heroTitle: 'توثيق يواكب الكود الخاص بك',
    heroLead: 'يبني Lumen موقع توثيق قابلاً للبحث ومتعدد الإصدارات من ملفات Markdown الموجودة في مستودعك.',
    start: 'ابدأ الآن', quick: ['التثبيت', 'الإعداد', 'النشر', 'الترحيل', 'حل المشكلات'],
    features: [['بحث سريع', 'فهرس نصي كامل يُبنى أثناء الترجمة ويُحمَّل في أقل من 50 مللي ثانية.'],
      ['وضع عدم الاتصال', 'تُخزَّن كل صفحة مؤقتاً بواسطة عامل الخدمة، فيواصل القراء العمل في القطار.'],
      ['توثيق بالإصدارات', 'يحصل كل إصدار على نسخته الخاصة من التوثيق مع منتقي للإصدار.']],
    guideTitle: 'البدء', onThisPage: 'في هذه الصفحة',
    sections: [['install', 'التثبيت'], ['configure', 'الإعداد'], ['deploy', 'النشر'], ['themes', 'السمات والهوية']],
    p1: 'ثبّت أداة سطر الأوامر باستخدام مدير الحزم. تحتاج إلى Node 20 أو أحدث وتعمل على macOS وLinux وWindows.',
    p2: 'يوجد الإعداد في ملف واحد lumen.config.json في جذر المستودع. لكل خيار قيمة افتراضية معقولة، لذا فإن الملف الفارغ إعداد صالح.',
    p3: 'يكتب Lumen مجلداً ثابتاً يمكن لأي خادم ويب استضافته. وجّه نظام التكامل المستمر إلى أمر البناء وارفع المجلد عند كل دمج.',
    p4: 'تُحدَّد الألوان والخطوط والشعار في كتلة السمة. حافظ على تباين نص المحتوى عند 4.5:1 أو أفضل.',
    callout: 'لا يرفع Lumen الكود المصدري الخاص بك أبداً. يعمل البناء بالكامل على جهازك أو في نظام التكامل المستمر الخاص بك، ويُنشأ فهرس البحث محلياً من الصفحات المعروضة.',
    side: ['مقدمة', 'البدء', 'مرجع الإعداد للمستودعات الكبيرة', 'النشر على الاستضافات الثابتة', 'الترحيل من الإصدار 1'],
    apiTitle: 'مرجع الواجهة البرمجية', apiLead: 'تطابق واجهة Node أداة سطر الأوامر. كل دالة تُرجع وعداً.',
    cols: ['الدالة', 'التوقيع', 'القيمة المُرجعة'],
    fns: [['build', 'build(options?: BuildOptions): Promise<BuildResult>', 'BuildResult'],
      ['createIndex', 'createIndex(pages: Page[], options: IndexOptions & { stemming?: boolean }): Promise<SearchIndex>', 'SearchIndex'],
      ['serve', 'serve(dir: string, port?: number): Server', 'Server']],
    clTitle: 'سجل التغييرات', legacy: 'الإصدارات الأقدم (أرشيف الإصدار 1)',
    releases: [['2.4.0', 'تُبرز نتائج البحث الآن الكلمات المطابقة. بناء تزايدي أسرع للمواقع الكبيرة.'],
      ['2.3.0', 'أصبحت اللغات من اليمين إلى اليسار مدعومة. يتذكر الشريط الجانبي الأقسام المفتوحة.'],
      ['2.2.1', 'إصلاح تعطل عند وجود صفحة بلا عناوين. المجموع الاختباري: sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08']],
    searchTitle: 'ابحث في التوثيق', searchLabel: 'بحث', searchPh: 'اكتب لتصفية الصفحات', noResults: 'لا توجد صفحات مطابقة.',
    nfTitle: 'الصفحة غير موجودة', nfText: 'الصفحة التي طلبتها غير موجودة. ربما نُقلت في الإصدار الأخير.', back: 'العودة إلى الصفحة الرئيسية',
  },
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const CSS = `
  :root { --ground: #0D1117; --raised: #161B22; --line: #30363D; --text: #E6EDF3; --muted: #9DA7B3;
          --link: #58A6FF; --ok: #3FB950; --warn: #D29922; }
  * { box-sizing: border-box; }
  html { background: var(--ground); }
  body { margin: 0; background: var(--ground); color: var(--text); font: 16px/1.6 Arial, "Liberation Sans", sans-serif; }
  a { color: var(--link); }
  a:focus-visible, button:focus-visible, input:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
  header.top { position: sticky; top: 0; z-index: 10; height: 56px; display: flex; align-items: center; gap: 24px;
               padding: 0 24px; background: var(--raised); border-bottom: 1px solid var(--line); }
  header.top .brand { font-weight: 700; color: var(--text); text-decoration: none; white-space: nowrap; }
  header.top nav.main { display: flex; gap: 20px; }
  header.top nav.main a { color: var(--text); text-decoration: none; }
  header.top nav.main a[aria-current] { color: var(--link); }
  .langs { margin-inline-start: auto; display: flex; gap: 10px; font-size: 14px; }
  .langs a { color: var(--muted); }
  #burger { display: none; background: none; color: var(--text); border: 1px solid var(--line); border-radius: 6px; padding: 4px 10px; font: inherit; min-height: 32px; }
  #menu { display: none; }
  main { max-width: 1200px; margin: 0 auto; padding: 32px 24px 64px; }
  h1 { font-size: 40px; line-height: 1.2; margin: 0 0 16px; }
  h2 { font-size: 24px; margin: 32px 0 8px; }
  p { max-width: 72ch; }
  .muted { color: var(--muted); }

  /* home */
  .hero { display: grid; grid-template-columns: 1fr 320px; gap: 32px; align-items: center; padding: 24px 0 32px; }
  .hero img { width: 100%; height: auto; }
  .btn { display: inline-block; background: var(--ok); color: #0D1117; font-weight: 600; text-decoration: none; padding: 10px 18px; border-radius: 6px; }
  .quick { display: flex; gap: 12px; flex-wrap: wrap; margin: 24px 0 0; padding: 0; list-style: none; }
  .quick a { color: var(--muted); }
  .cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; margin-top: 24px; }
  .card { background: var(--raised); border: 1px solid var(--line); border-radius: 8px; padding: 20px; min-width: 0; }
  /* PLANTED (bug 2): titles are kept on one line and cut, with no ellipsis. Fine in English, clipped in German. */
  .card h3 { margin: 0 0 8px; font-size: 20px; white-space: nowrap; overflow: hidden; }
  .card p { margin: 0; color: var(--muted); }

  /* docs */
  .docs { display: grid; grid-template-columns: 240px minmax(0, 1fr) 200px; gap: 32px; align-items: start; }
  .side { position: sticky; top: 72px; }
  .side ul, .toc ul { list-style: none; margin: 0; padding: 0; }
  .side li { margin: 6px 0; }
  .side a { display: block; color: var(--muted); text-decoration: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  /* PLANTED (expected miss M2): hovered sidebar links drop to near-invisible contrast. */
  .side a:hover { color: #2B3139; }
  .side a[aria-current] { color: var(--text); font-weight: 600; }
  .toc { position: sticky; top: 72px; font-size: 14px; }
  .toc h2 { font-size: 14px; margin: 0 0 8px; text-transform: uppercase; color: var(--muted); }
  .toc li { margin: 4px 0; }
  .toc a { color: var(--muted); text-decoration: none; }
  .callout { position: relative; background: var(--raised); border: 1px solid var(--line); border-radius: 8px; padding: 12px 16px 12px 40px; max-width: 72ch; text-align: justify; }
  .callout p { margin: 0; }
  .flow { margin: 24px 0; max-width: 100%; overflow-x: auto; }
  .flow svg { max-width: 100%; height: auto; }
  .flow .node rect { fill: var(--raised); stroke: var(--line); stroke-width: 1.5; }
  .flow .node text { fill: var(--text); font-size: 18px; }
  .flow .node { outline: none; }
  .flow .node:focus-visible rect { stroke: var(--text); stroke-width: 3; }
  .flow .arrow { stroke: var(--line); stroke-width: 2; fill: none; }
  .flow .caption { fill: var(--text); font-size: 5px; }
  .callout .icon { position: absolute; left: 14px; top: 12px; color: var(--warn); font-weight: 700; }
  /* PLANTED (bug 4): the RTL override moves the padding but not the icon, so text runs under it. */
  [dir=rtl] .callout { padding: 12px 40px 12px 16px; }
  pre { background: var(--raised); border: 1px solid var(--line); border-radius: 8px; padding: 14px 16px; overflow-x: auto; font-size: 14px; direction: ltr; text-align: left; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .k { color: var(--link); } .s { color: var(--ok); } .n { color: var(--warn); }

  /* api */
  table.ref { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 14px; }
  table.ref th, table.ref td { border-bottom: 1px solid var(--line); padding: 8px 10px; text-align: start; vertical-align: top; }
  table.ref th:nth-child(1) { width: 20%; } table.ref th:nth-child(3) { width: 20%; }
  /* PLANTED (bug 5): long signatures may not wrap, and the fixed layout lets them run over the next column. */
  table.ref td code { white-space: nowrap; }

  /* changelog */
  /* PLANTED (bug 8): release notes may hold long unbreakable tokens (checksums); nothing lets them wrap, so phones scroll sideways. */
  .release { border-bottom: 1px solid var(--line); padding: 8px 0 16px; }
  .release h2 { margin-top: 16px; }
  /* PLANTED (bug 3): a leftover link colour from the old theme. */
  a.legacy { color: #A371F7; }

  /* search */
  .search label { display: block; font-weight: 600; margin-bottom: 6px; }
  .search input { width: 100%; max-width: 480px; background: var(--raised); color: var(--text); border: 1px solid var(--line); border-radius: 6px; padding: 10px 12px; font: inherit; }
  .search input::placeholder { color: var(--muted); }
  #results { list-style: none; padding: 0; } #results li { margin: 10px 0; }

  footer { border-top: 1px solid var(--line); padding: 24px; text-align: center; color: var(--muted); font-size: 14px; }

  @media (max-width: 1100px) { .docs { grid-template-columns: 220px minmax(0, 1fr); } .toc { display: none; } }
  @media (max-width: 760px) {
    header.top { gap: 12px; padding: 0 16px; }
    header.top nav.main { display: none; }
    #burger { display: block; }
    /* PLANTED (bug 6): the open menu sits below the sticky header in the stacking order, so its first links are covered. */
    #menu:target, #menu.open { display: block; position: fixed; top: 0; left: 0; right: 0; z-index: 5; background: var(--raised);
                               border-bottom: 1px solid var(--line); padding: 8px 16px 16px; }
    #menu a { display: block; padding: 10px 0; color: var(--text); text-decoration: none; }
    .hero { grid-template-columns: 1fr; }
    .hero img { max-width: 240px; }
    .cards { grid-template-columns: 1fr; }
    .docs { grid-template-columns: minmax(0, 1fr); }
    .side { position: static; }
    h1 { font-size: 30px; }
  }
  @media (max-width: 480px) {
    /* PLANTED (bug 1): the quick links are squeezed into fixed 52 px columns that cannot wrap. */
    .quick { display: grid; grid-template-columns: repeat(5, 52px); gap: 8px; }
    .quick li { white-space: nowrap; }
  }
`;

const PAGES = [['/', 'home'], ['/docs', 'docs'], ['/api', 'api'], ['/changelog', 'changelog'], ['/search', 'search']];

function layout(t, lang, path, title, body, menuOpen = false) {
  const L = (p) => `${p}?lang=${lang}`;
  const nav = PAGES.map(([p, k]) => `<a href="${L(p)}"${p === path ? ' aria-current="page"' : ''}>${esc(t[k])}</a>`).join('');
  const langs = [['en', 'English'], ['de', 'Deutsch'], ['ar', 'العربية']]
    .map(([c, n]) => `<a href="${path}?lang=${c}" lang="${c}"${c === lang ? ' aria-current="true"' : ''}>${n}</a>`).join('');
  return `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} · ${esc(t.site)}</title>
<link rel="icon" href="data:,"><style>${CSS}</style></head><body>
<header class="top"><a class="brand" href="${L('/')}">${esc(t.site)}</a><nav class="main" aria-label="${esc(t.menu)}">${nav}</nav>
<div class="langs">${langs}</div>
<button id="burger" type="button" aria-controls="menu" aria-expanded="${menuOpen}">${esc(t.menu)}</button></header>
<nav id="menu"${menuOpen ? ' class="open"' : ''} aria-label="${esc(t.menu)} (mobile)">${menuOpen ? nav : ''}</nav>
<template id="menu-links">${nav}</template>
<main data-ready>${body}</main>
<footer>© 2026 Lumen · <a href="${L('/changelog')}">${esc(t.changelog)}</a></footer>
<script>
  const b = document.getElementById('burger'), m = document.getElementById('menu');
  b.addEventListener('click', () => { const o = m.classList.toggle('open'); b.setAttribute('aria-expanded', String(o));
    m.replaceChildren(...(o ? document.getElementById('menu-links').content.cloneNode(true).childNodes : [])); });
</script></body></html>`;
}

const pages = {
  home: (t, lang) => [t.heroTitle, `
<section class="hero"><div><h1>${esc(t.heroTitle)}</h1><p class="muted">${esc(t.heroLead)}</p>
<a class="btn" href="/docs?lang=${lang}">${esc(t.start)}</a>
<ul class="quick">${t.quick.map((q, i) => `<li><a href="/docs?lang=${lang}#${t.sections[Math.min(i, 3)][0]}">${esc(q)}</a></li>`).join('')}</ul></div>
<img src="/hero.svg" width="320" height="200"></section>
<section class="cards">${t.features.map(([h, p]) => `<article class="card"><h3>${esc(h)}</h3><p>${esc(p)}</p></article>`).join('')}</section>`],
  // PLANTED (bug 7): the hero image above has no alt attribute.

  docs: (t, lang) => [t.guideTitle, `
<div class="docs"><aside class="side"><nav aria-label="${esc(t.docs)}"><ul>
${t.side.map((s, i) => `<li><a href="${['/docs?lang=' + lang, '/docs?lang=' + lang, '/docs?lang=' + lang + '#configure', '/docs?lang=' + lang + '#deploy', '/docs/migrate?lang=' + lang][i]}" title="${esc(s)}"${i === 1 ? ' aria-current="page"' : ''}>${esc(s)}</a></li>`).join('')}
</ul></nav></aside>
<article><h1>${esc(t.guideTitle)}</h1>
<h2 id="install">${esc(t.sections[0][1])}</h2><p>${esc(t.p1)}</p>
<pre tabindex="0"><code><span class="k">npm</span> install --save-dev <span class="s">@lumen/cli</span>
<span class="k">npx</span> lumen build --out <span class="s">./site</span> --concurrency <span class="n">4</span> --base-url <span class="s">https://docs.example.com/my-very-long-project-name/</span></code></pre>
<h2 id="configure">${esc(t.sections[1][1])}</h2><p>${esc(t.p2)}</p>
<div class="callout" role="note"><span class="icon" aria-hidden="true">!</span><p>${esc(t.callout)}</p></div>
${FLOW}
<h2 id="deploy">${esc(t.sections[2][1])}</h2><p>${esc(t.p3)}</p>
<h2 id="themes">${esc(t.sections[3][1])}</h2><p>${esc(t.p4)}</p>
</article>
<aside class="toc"><h2>${esc(t.onThisPage)}</h2><ul>${t.sections.map(([id, s]) => `<li><a href="#${id}">${esc(s)}</a></li>`).join('')}</ul></aside></div>`],

  api: (t) => [t.apiTitle, `<h1>${esc(t.apiTitle)}</h1><p class="muted">${esc(t.apiLead)}</p>
<table class="ref"><thead><tr>${t.cols.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>
${t.fns.map(([n, s, r]) => `<tr><td><code>${esc(n)}</code></td><td><code>${esc(s)}</code></td><td><code>${esc(r)}</code></td></tr>`).join('')}
</tbody></table>
<h2>Example</h2>
<pre tabindex="0"><code><span class="k">import</span> { build } <span class="k">from</span> <span class="s">'@lumen/cli'</span>;
<span class="k">const</span> result = <span class="k">await</span> build({ out: <span class="s">'./site'</span>, concurrency: <span class="n">4</span> });</code></pre>`],

  changelog: (t, lang) => [t.clTitle, `<h1>${esc(t.clTitle)}</h1>
${t.releases.map(([v, s]) => `<section class="release"><h2>${v}</h2><p>${esc(s)}</p></section>`).join('')}
<p><a class="legacy" href="/changelog?lang=${lang}#v1">${esc(t.legacy)}</a></p>`],

  search: (t, lang) => [t.searchTitle, `<h1>${esc(t.searchTitle)}</h1><div class="search">
<label for="q">${esc(t.searchLabel)}</label><input id="q" type="search" placeholder="${esc(t.searchPh)}" autocomplete="off">
<ul id="results">${PAGES.slice(1).map(([p, k]) => `<li><a href="${p}?lang=${lang}">${esc(t[k])}</a></li>`).join('')}</ul>
<p id="none" class="muted" hidden>${esc(t.noResults)}</p></div>
<script>
  const q = document.getElementById('q'), items = [...document.querySelectorAll('#results li')], none = document.getElementById('none');
  q.addEventListener('input', () => { const v = q.value.trim().toLowerCase(); let n = 0;
    for (const li of items) { const hit = li.textContent.toLowerCase().includes(v); li.hidden = !hit; n += hit; } none.hidden = n > 0; });
</script>`],

  notFound: (t, lang) => [t.nfTitle, `<h1>${esc(t.nfTitle)}</h1><p>${esc(t.nfText)}</p><p><a href="/?lang=${lang}">${esc(t.back)}</a></p>`],
};

// How a build flows, as a drawing (data-eye-drawing): its boxes take focus and draw their own focus mark, and its
// spacing and corners are the drawing's own, not the page's scales.
// PLANTED tiny text: the arrow's caption is drawn at 5 px on screen, too small to read at any width.
const FLOW = `<figure class="flow"><svg data-eye-drawing role="group" aria-label="Build flow" viewBox="0 0 600 120" width="600" height="120">
  <g class="node" tabindex="0" role="img" aria-label="Sources: your Markdown files"><rect x="6" y="30" width="150" height="60" rx="7"/><text x="81" y="66" text-anchor="middle">Sources</text></g>
  <g class="node" tabindex="0" role="img" aria-label="Build: renders pages on your machine"><rect x="225" y="30" width="150" height="60" rx="7"/><text x="300" y="66" text-anchor="middle">Build</text></g>
  <g class="node" tabindex="0" role="img" aria-label="Site: static pages and a local search index"><rect x="444" y="30" width="150" height="60" rx="7"/><text x="519" y="66" text-anchor="middle">Site</text></g>
  <path class="arrow" d="M156 60 H225 M375 60 H444"/><text class="caption" x="410" y="52" text-anchor="middle">offline</text>
</svg></figure>`;
const HERO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><rect width="320" height="200" rx="12" fill="#161B22"/>
<rect x="24" y="28" width="180" height="14" rx="4" fill="#58A6FF"/><rect x="24" y="58" width="260" height="8" rx="4" fill="#30363D"/>
<rect x="24" y="76" width="230" height="8" rx="4" fill="#30363D"/><rect x="24" y="94" width="250" height="8" rx="4" fill="#30363D"/>
<rect x="24" y="140" width="96" height="30" rx="6" fill="#3FB950"/></svg>`;

createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/hero.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(HERO); }
  if (url.pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
  const cookieLang = /(?:^|;\s*)lang=(\w+)/.exec(req.headers.cookie ?? '')?.[1];
  const lang = T[url.searchParams.get('lang')] ? url.searchParams.get('lang') : T[cookieLang] ? cookieLang : 'en';
  const t = T[lang];
  const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/$/, '') : url.pathname;
  const key = Object.fromEntries(PAGES)[pathname];
  const [title, body] = (pages[key] ?? pages.notFound)(t, lang);
  res.writeHead(key ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': `lang=${lang}; Path=/; SameSite=Lax` });
  res.end(layout(t, lang, key ? pathname : '', title, body, url.searchParams.get('menu') === 'open'));
}).listen(port, '127.0.0.1', () => console.log(`listening ${port}`));
