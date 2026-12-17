# Coastal Docs (Coastal Specified Products)

A phone app (Progressive Web App) for finding Carlisle SynTec documents: PDS, SDS, details,
specifications, warranties, product literature, codes and design advisories. Results show right in
the app from docs.json, a copy of CarlisleSyntec.com's full public document list (1,729 documents
as of Dec 17 2026). Tapping a result opens Carlisle's current PDF.

## Files
- index.html – the app
- docs.json – the document library index (rebuild with: python3 build_index.py docs.json)
- build_index.py – refreshes docs.json from CarlisleSyntec.com
- manifest.json, sw.js, icon-*.png – make it installable on a phone home screen and work offline (the shell)

## Put it online (one time, free)
Any static host works. Easiest options:
1. Netlify Drop: go to app.netlify.com/drop and drag this whole folder in. You get a https link.
2. GitHub Pages: put these files in a repo and turn on Pages.

## Install on phones
- iPhone: open the link in Safari, tap Share, then "Add to Home Screen".
- Android: open the link in Chrome, tap the ⋮ menu, then "Install app" / "Add to Home screen".

## Later: App Store / Google Play
The same files can be wrapped with Capacitor (capacitorjs.com) to make real store apps.
