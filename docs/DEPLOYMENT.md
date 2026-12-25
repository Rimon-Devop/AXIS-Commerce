# Deployment

**Nothing is deployed.** This page describes how AXIS would be run and what that costs. It needs the owner's accounts first.

## What has to run

| Part            | Command             | Memory in the rehearsal |
| --------------- | ------------------- | ----------------------- |
| API and web app | `pnpm start`        | 243 MB                  |
| Worker          | `pnpm start:worker` | 105 MB                  |
| MongoDB 9.0     | A replica set       | 367 MB                  |

The API serves the web app, so there is one HTTPS address and no CORS. GitHub Pages cannot host AXIS, because it runs no server and no database.

Run one API process. Rate limits are counted inside it, and several processes would each count for themselves. Several workers are fine.

## Where it could run

The owner wants free hosting for this portfolio demo. Plans and prices were looked up on 25 December 2026 through search results from the providers' own sites, because the pages could not be opened from the development machine. Check them before signing up.

| Choice                                          | Cost                                   | For and against                                                                                                                                   |
| ----------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Render Free and MongoDB Atlas Free** (chosen) | Free                                   | Runs AXIS as it is, with the worker inside the one program. [Sleeps after 15 minutes without visitors and then takes about a minute][render-free] |
| Vercel Hobby                                    | Free                                   | No program that keeps running, and [timed jobs once a day][vercel-cron]. The background work would have to be rebuilt                             |
| Cloudflare Workers Free                         | Free                                   | [10 ms of processor time per request][cf-limits], too little for this server. [Containers need the paid plan][cf-containers]                      |
| GitHub Pages                                    | Free                                   | Files only, no server and no database                                                                                                             |
| One small server                                | From [€5.99 a month][hetzner], and tax | Never sleeps. You install updates and keep backups yourself                                                                                       |

[render-free]: https://render.com/docs/free
[vercel-cron]: https://vercel.com/docs/plans/hobby
[cf-limits]: https://developers.cloudflare.com/workers/platform/limits/
[cf-containers]: https://developers.cloudflare.com/containers/
[hetzner]: https://www.hetzner.com/cloud/cost-optimized/

## Free: Render and MongoDB Atlas

[render.yaml](../render.yaml) holds every setting except the database address. Nobody has to run a command.

1. **Database.** Create an account at MongoDB Atlas and a **Free** cluster in Singapore, next to the website (`region` in render.yaml). Add a database user with a long generated password and the role "Read and write to any database". Under network access allow `0.0.0.0/0`, because a free Render service has no address of its own. The password is then the only lock, so use it nowhere else.
2. **Address of the database.** Choose Connect, Drivers, and copy the `mongodb+srv://…` address with the password filled in. Never put it into the repository or a chat.
3. **Website.** Create an account at Render with GitHub, choose New, Blueprint, and this repository. Paste the address when it asks for `MONGODB_URI`. Do not add a payment method. Without one, Render [stops the service][render-bandwidth] at a limit instead of charging.
4. **First start.** AXIS fills the empty database itself. Later starts change nothing.
5. **Check.** Open the address, open the demo, place an order in the shop and look at **Activity**.

Every push to `main` then publishes a new version.

| Limit                                                           | What it means                                                                                                     |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Sleep after 15 minutes                                          | The first visitor waits about a minute and sees Render's own waiting page                                         |
| [750 hours a month][render-free]                                | Enough for one service, even if it never sleeps                                                                   |
| [5 GB of traffic a month][render-bandwidth]                     | Enough for thousands of visits. Beyond it the site stops until the next month                                     |
| [512 MB, 100 operations a second in the database][atlas]        | A demo copy takes 1.7 MB. It writes 4,561 documents, and how strictly Atlas counts them is known only after a try |
| [The database pauses after 30 days without a connection][atlas] | It has to be resumed by hand in Atlas                                                                             |
| No backup                                                       | Nothing here needs one. An emptied database fills itself again                                                    |

[render-bandwidth]: https://render.com/docs/outbound-bandwidth
[atlas]: https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/

**Not tried yet:** Atlas, Render's build, and the number of proxies in front of the service (`TRUST_PROXY_HOPS`). If it is wrong, visitors share one limit for opening demos. Check it after the first start.

If the first fill is interrupted, AXIS says so in its log and does not start. Delete the database in Atlas and start the service again.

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
| `DEMO_SPARE_COPY`  | `true` keeps one copy ready for the next visitor. For a slow server                      |
| `RUN_WORKER`       | `true` runs the worker inside the API program. Then leave out `pnpm start:worker`        |
| `SEED_WHEN_EMPTY`  | `true` fills a new, empty database at the start                                          |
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

The free setup ran on the same day with all of its settings, a tenth of a processor and a local MongoDB 8.0.40, the version Atlas uses on its free plan.

| Step                                    | Result                                  |
| --------------------------------------- | --------------------------------------- |
| First start with an empty database      | Filled and ready after 30 to 40 seconds |
| Later start                             | Ready after 7 to 9 seconds              |
| Open the demo, copy made on the spot    | 19.5 seconds                            |
| Open the demo, copy waiting             | 0.3 seconds                             |
| Overview, orders and shop after that    | 0.3 to 0.4 seconds each                 |
| Memory of the one program               | At most 217 MB of the 512 MB            |
| All integration tests on MongoDB 8.0.40 | Pass                                    |

The database was not slowed down in this rehearsal, as the free one will be.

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
