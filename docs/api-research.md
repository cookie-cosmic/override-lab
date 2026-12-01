# API research for Override Lab

The optional [Reverse API Engineer](https://github.com/kalil0321/reverse-api-engineer)
tool can inspect a website's browser traffic and generate a draft JavaScript API client.
It is a developer tool, not a web feature. Override Lab's production event data still comes
from the official VEX Events API through `server/ingest/robotevents.js`.

## Local setup (64-bit Windows)

1. Install Python 3.11+ and `uv`, then install the reviewed version:
   `uv tool install "reverse-api-engineer[codex]==0.17.0"`.
2. In a terminal, run `npm run api:research`. Configure the tool's SDK to `codex`
   and output language to `javascript` in its `/settings` screen if needed.
3. Capture only a site and account you are authorized to inspect. Use a test browser
   session without owner credentials. Browser recordings can contain cookies and tokens.
4. The launcher starts in `.local-api-research/`, which Git ignores. Inspect the
   generated client and any captured traffic before copying code into `server/ingest/`.
   Do not copy secrets or private endpoints into the repository.
5. Keep the official VEX Events API as the primary source. If a new approved source
   adds missing information, adapt the generated code behind a server-side provider,
   add explicit timeouts, pagination and error handling, and verify the behavior with
   representative event fixtures before deployment.

The launcher is intentionally interactive and is absent from `npm run build`, Render's
startup and Firebase Hosting. A generated client has no production access until a
developer reviews and integrates it separately.
