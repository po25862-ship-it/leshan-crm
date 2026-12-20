// Only include the current build's local assets. No login scripts or staff metadata.
const fs=require('node:fs');
const {entrypoints}=JSON.parse(fs.readFileSync('build/asset-manifest.json','utf8'));
const assets=entrypoints.map(p=>p.endsWith('.css')?'<link rel="stylesheet" href="/'+p+'">':'<script defer src="/'+p+'"></script>').join('');
fs.writeFileSync('build/tour.html',`<!doctype html><html lang="zh-Hant-TW"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive"><meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#19523f"><title>帶看生活地圖｜樂善房仲</title>
<meta name="description" content="查看本次帶看的物件、社區及附近生活機能。">${assets}</head>
<body><div id="root">正在開啟帶看地圖…</div></body></html>`);
