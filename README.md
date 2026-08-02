# GRE Vocab Podcast

A single-page app that reads your GRE word list out loud, hands-free, like a podcast.
Plain HTML/CSS/JS — no build step, no framework, no backend.

## Run locally

```
python3 -m http.server
```

then open http://localhost:8000

## Deploy

**Netlify Drop**
1. Go to https://app.netlify.com/drop
2. Drag this project folder onto the page
3. Done — you get a live URL immediately

**Vercel**
1. `npm i -g vercel`
2. Run `vercel` inside this project folder
3. Follow the prompts

**GitHub Pages**
1. Push this folder to a GitHub repo
2. In the repo Settings → Pages, set source to the `main` branch, root folder
3. Visit the published URL GitHub gives you
