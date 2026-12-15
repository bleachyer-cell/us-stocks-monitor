# OKX Observer
Standalone Cloudflare Worker, no storage bindings, no persistent account data, no secrets in Git. Only GET requests to six fixed OKX account endpoints.
Deploy as a NEW Worker named okx-observer, production branch okx-observer, root /, deploy npx wrangler deploy, no build command, disable preview builds. Never change the existing stock Worker production branch.
Configure Cloudflare Access Managed OAuth on this Worker only, owner email allowlist. Set ACCESS_TEAM_DOMAIN, ACCESS_AUD, ACCESS_ALLOWED_EMAIL. Test unauthenticated request rejection and authorized MCP handshake before adding OKX_API_KEY, OKX_SECRET_KEY, OKX_PASSPHRASE as Worker Secrets. OKX API key must have read-only permissions. No shared database. Keep preview URLs disabled. Use the API hostname for the account's actual region, if necessary.

Initial production deployment after connecting the dedicated Worker to this branch. No account credentials are configured by this commit.
