# Deploying

Two pieces, deployed separately.

| Piece | Where | Why |
| --- | --- | --- |
| `apps/web` | Netlify | Static build, nothing else needed |
| `apps/api` | Render / Railway / Fly | Long-running process |

**The API cannot run on Netlify.** Writing a chapter takes 60–90 seconds, the
generation queue keeps state between requests, and prefetch continues working
after a response is sent. Netlify Functions are built for the opposite of all
three. Anywhere that runs a normal Node process works unchanged.

## 1. The API

Deploy `apps/api` with:

- **Root Directory:** *blank* — npm workspaces install from the repo root
- **Build:** `npm install`
- **Start:** `npm run start --workspace=@bible/api`
- **Health check:** `/health`

**The build command must be exactly `npm install`.** Most hosts default to
`npm install; npm run build`, which builds every workspace — including the web
app, which the API does not need and which will fail here. There is nothing to
compile: the server runs TypeScript directly through `tsx`.

That is also why `tsx` is a runtime dependency of `@bible/api` rather than a dev
one. With `NODE_ENV=production` set, npm skips devDependencies entirely, so
anything the server actually needs to boot has to be a real dependency. A
devDependency that the start command depends on produces a build that passes and
a process that will not start.

Environment variables:

```
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-5.4
MONGODB_URI=mongodb+srv://user:password@cluster/bible?retryWrites=true&w=majority
MONGODB_DB=bible
NODE_ENV=production
ALLOW_GENERATION=true          # off unless set — it spends money per call
PREFETCH_NEXT_CHAPTER=true
CORS_ORIGINS=https://your-site.netlify.app
PORT=8787                      # most hosts override this; the app reads theirs
```

Then in **MongoDB Atlas → Network Access**, allow your host's outbound IPs.
Platforms with dynamic egress may require `0.0.0.0/0`; if so, make the database
user `readWrite` on the one database rather than Atlas Admin, so a leaked
credential cannot drop the cluster.

`ALLOW_GENERATION` deserves a moment's thought. It is off by default outside
development because the endpoint bills your OpenAI account on every call and has
no authentication in front of it. Turning it on with a public front end means
anyone who finds the URL can spend your money. Until there are accounts and rate
limiting, either leave it off and pre-generate chapters with the CLI, or accept
that exposure knowingly.

## 2. The front end

1. Put the API's public URL into the `/api/*` redirect in `netlify.toml`.
2. Connect the repository in Netlify. `netlify.toml` supplies the build command
   and publish directory.

Proxying `/api/*` through Netlify keeps the browser on a single origin, so there
is no CORS to configure and no `VITE_API_BASE_URL` to set. Use that variable
only if you would rather call the API host directly — in which case
`CORS_ORIGINS` on the server has to name your Netlify domain.

## 3. Scripture text

The API reads Scripture from MongoDB, so the database must be populated before
the first deploy:

```bash
npm run ingest                                   # fetch text to disk
npm run push:scripture --workspace=@bible/api    # upload to Atlas
```

Run once from any machine that can reach Atlas. `data/` is gitignored and never
deployed — production reads from the database.

## Verifying

```bash
curl https://your-api-host/health                        # {"status":"ok"}
curl https://your-api-host/api/books | head              # 66 books
curl https://your-site.netlify.app/api/books | head      # proxy works
```

If the last one returns HTML, the `/api/*` redirect is missing or is ordered
below the SPA fallback.
