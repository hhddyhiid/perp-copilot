# Hosting the demo

The public demo runs on the same small box that serves `check.amerb.com`
(Debian 12, nginx in front, Cloudflare at the edge):

- **URL**: <https://check.amerb.com/perp/>
- **Process**: `perp-copilot.service` (systemd), Node 22 at
  `/opt/node-v22.14.0-linux-x64/bin/node`, listening on `127.0.0.1:8790`
- **Files**: `/opt/perp-copilot` (`dist/`, `web/`, production `node_modules/`,
  paper state in `state/`)
- **nginx**: a `location ^~ /perp/` block inside both `check.amerb.com` server
  blocks in `/etc/nginx/sites-enabled/check-amerb.conf`, proxying to
  `http://127.0.0.1:8790/`

The dashboard is served from a sub-path, so `web/index.html` and `web/app.js`
use **relative** asset and API paths (`styles.css`, `api/state`). At `/` they
resolve to `/styles.css` and `/api/state`; at `/perp/` they resolve under the
prefix. `location = /perp` redirects to `/perp/` so the relative paths resolve
correctly.

## The unit

```ini
[Unit]
Description=Perp Copilot dashboard (paper trading demo)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/perp-copilot
Environment=PORT=8790
Environment=DATA_DIR=/opt/perp-copilot/state
Environment=NODE_ENV=production
ExecStart=/opt/node-v22.14.0-linux-x64/bin/node /opt/perp-copilot/dist/src/server.js
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

## The nginx block

```nginx
    location = /perp { return 301 /perp/; }
    location ^~ /perp/ {
        proxy_pass http://127.0.0.1:8790/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_read_timeout 30s;
        expires -1;
    }
```

## Updating the deployment

```bash
# locally
npm run build
tar -czf /tmp/perp.tgz dist web package.json package-lock.json
# on the box
scp /tmp/perp.tgz root@<host>:/opt/perp-copilot/
ssh root@<host> 'cd /opt/perp-copilot && tar -xzf perp.tgz && rm perp.tgz && systemctl restart perp-copilot'
```

The walkthrough video is served as a static file: `web/demo.mp4` (copied from
`docs/demo.mp4` at deploy time, gitignored). The server answers byte ranges, so
the browser player can seek: <https://check.amerb.com/perp/demo.mp4>.

`CLUSTER`, `SOLANA_RPC_URL` and `DATA_DIR` are environment variables of the
unit; adding an RPC turns attestations on, and the dashboard switches from
`paper · live phoenix data` to `<cluster> · N attested`.

The box holds no key: the deployed instance runs without `SOLANA_RPC_URL`, so
it does no on-chain writes and keeps no wallet. It is a read-only view of live
Phoenix data plus a local paper book.
