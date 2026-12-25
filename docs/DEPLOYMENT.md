# Deployment

**Nothing is deployed.** This page describes how AXIS would be run and what that costs. It needs the owner's account and approval first.

## What has to run

| Part            | Command             | Memory in the rehearsal |
| --------------- | ------------------- | ----------------------- |
| API and web app | `pnpm start`        | 243 MB                  |
| Worker          | `pnpm start:worker` | 105 MB                  |
| MongoDB 9.0     | A replica set       | 367 MB                  |

The API serves the web app, so there is one HTTPS address and no CORS. GitHub Pages cannot host AXIS, because it runs no server and no database.

Run one API process. Rate limits are counted inside it, and several processes would each count for themselves. Several workers are fine.

## Where it could run

Prices were looked up on 25 December 2026 through search results from the providers' own sites, because the pages could not be opened from the development machine. Check them before ordering. Taxes come on top.

| Choice                             | Monthly cost                                                   | For and against                                                                                                                                                                   |
| ---------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **One small server** (recommended) | From [€5.99 for a Hetzner CX23][hetzner]                       | Everything on one machine and the lowest price. You install updates and keep backups elsewhere yourself                                                                           |
| Render and MongoDB Atlas Free      | From [$7 per process][render], so about $14 for API and worker | No server to look after. The free database holds [512 MB, allows 100 operations a second and has no backup][atlas]. Render's free plan has no workers and sleeps after 15 minutes |
| Render and MongoDB Atlas Flex      | About $22 to $44                                               | As above, with [5 GB and daily backups][flex] for [$8 to $30][flex-cost]                                                                                                          |

AXIS was not tested on any of them. Transactions on the two Atlas plans must be tried before choosing them.

[hetzner]: https://www.hetzner.com/cloud/cost-optimized/
[render]: https://render.com/pricing
[atlas]: https://www.mongodb.com/pricing
[flex]: https://www.mongodb.com/docs/atlas/reference/flex-limitations/
[flex-cost]: https://www.mongodb.com/docs/atlas/billing/atlas-flex-costs/

## Settings

Set these in the host's secret store or in a file that only the service can read. The app names every wrong setting and does not start.

| Name               | Value                                                                                    |
| ------------------ | ---------------------------------------------------------------------------------------- |
| `NODE_ENV`         | `production`. Turns on secure cookies and HSTS                                           |
| `APP_ORIGIN`       | The public address, which must start with `https://`                                     |
| `MONGODB_URI`      | With `replicaSet=…` and, for a remote database, a user with rights on this database only |
| `SESSION_SECRET`   | `openssl rand -base64 48`. The same for API and worker. A new one ends every session     |
| `TRUST_PROXY_HOPS` | The number of proxies in front, usually `1`. Too high lets visitors fake their address   |
| `DEMO_MODE`        | `true` for the public demo                                                               |
| `DEMO_MAX_COPIES`  | 40 by default. Lower it on a small database                                              |

## On one server

These steps follow the rehearsal below, but were not run on a rented server.

1. Install Node.js 22.22 or newer, pnpm 10, MongoDB 9.0 and Caddy. Open only ports 22, 80 and 443.
2. In `mongod.conf`, set `replication.replSetName: rs0` and `net.bindIp: 127.0.0.1`. Restart MongoDB and run `rs.initiate()` once in `mongosh`.
3. As a user without administrator rights, clone the repository, write `.env`, then run:

   ```bash
   pnpm install --frozen-lockfile && pnpm build
   ```

4. Fill the empty database. This refuses a database that already holds data. Keep the password it prints.

   ```bash
   pnpm seed --first
   ```

5. Create two services like this one, the second with `pnpm start:worker`:

   ```ini
   [Service]
   User=axis
   WorkingDirectory=/srv/axis
   ExecStart=/usr/bin/pnpm start
   Restart=always

   [Install]
   WantedBy=multi-user.target
   ```

6. Give Caddy the address. It fetches the certificate itself.

   ```text
   axis.example.com {
     reverse_proxy 127.0.0.1:4000
   }
   ```

7. Check that `https://…/api/v1/ready` answers `{"status":"ready"}`, open the demo, place an order in the shop and look at **Activity**. It says so when the worker is not running.

## Updates and going back

- Back up first. Then `git pull`, install, build, and restart the API and the worker.
- To go back, check out the previous commit, build and restart.
- Both programs create the indexes the code declares when they start, and drop others.
- There is no migration tool, because no released version has data to migrate. New fields get a default, so old documents stay readable. A change that is not like this needs its own script, a backup and a restore test.
- If a change broke data, stop both programs and restore the backup.

## Backup and restore

Each night, to another machine:

```bash
mongodump --uri "$MONGODB_URI" --gzip --archive=axis-$(date +%F).gz
```

Restore into a second name first and look at it. The original stays untouched:

```bash
mongorestore --uri "$MONGODB_SERVER_URI" --gzip --archive=axis-2026-12-25.gz --nsFrom 'axis.*' --nsTo 'axis_check.*'
```

A dump taken while people write may split a change in two. Stop both programs for an exact one. Backups hold password hashes and customer data, so keep them encrypted.

## What is deleted, and when

| Data                       | Kept                                                     |
| -------------------------- | -------------------------------------------------------- |
| Demo copy                  | 60 minutes, then deleted within 5 minutes                |
| Session                    | 12 hours, or 60 minutes in the demo                      |
| Invitation                 | Works for 7 days and once                                |
| Keys of repeated requests  | 7 days                                                   |
| Unconfirmed order file     | 1 day                                                    |
| Name and email in webhooks | Until the job is done                                    |
| Tracking events            | No limit yet. A real shop needs one                      |
| Audit log                  | No limit. No route changes or deletes entries            |
| Server logs                | Up to the host. They hold no cookie, password or address |

## Rehearsal

On 25 December 2026 the built programs ran with `NODE_ENV=production` behind a local HTTPS proxy with a self-made certificate and a new MongoDB 9.0.9.

| Step                                    | Result                                                     |
| --------------------------------------- | ---------------------------------------------------------- |
| `pnpm seed` in production               | Refused                                                    |
| `pnpm seed --first`, then again         | Filled, then refused                                       |
| Open the demo over HTTPS                | Works. Cookie `__Host-axis_session`, `Secure`, `HttpOnly`  |
| `mongodump`, then restore to a new name | 9,498 documents restored, none failed. The file has 433 kB |
| `SIGTERM`                               | Both programs end                                          |

A log line, without its process and machine name:

```json
{
  "level": 30,
  "time": 1798223126657,
  "requestId": "5604bdfd-3031-473d-94d9-ad1565f58981",
  "method": "GET",
  "path": "/api/v1/ready",
  "status": 200,
  "ms": 7
}
```
