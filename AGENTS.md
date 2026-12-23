# Deployment & Workflow Rules

## GitHub-First → Vercel Auto-Deploy
- Always verify changes locally before pushing:
  - `npm test`
  - `npm run build`
- Always commit and push changes to **GitHub** (`https://github.com/itsankitchandra/Kpfs-Cricket-Auction.git`, branch `main`) first.
- Vercel project `kpfs-premiere-league-2027` is linked to GitHub (`itsankitchandra/Kpfs-Cricket-Auction`, production branch `main`) and automatically runs `npm install` + `npm test && npm run build` to deploy every `main` push to `https://kpfs-premiere-league-2027.vercel.app`.
- Do **not** bypass GitHub with direct manual `vercel deploy --prod` pushes unless the user explicitly asks for an emergency manual deploy.
- Never commit `.env`, `.env.local`, `.vercel`, `node_modules`, or `dist`.
