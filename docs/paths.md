# Where everything lives

This file also goes into the release zip as `paths.md` (scripts/build-release.sh).

## On the server (Windows, Docker Desktop)

Everything in one folder: the **data folder**, its path in `C:\ProgramData\dilovod\data.txt`
(one line). The program lives in its `program\` subfolder; a new version is **unpacked anywhere**,
its `start.cmd` copies it into `program\`, and the unpacked folder is then deleted by the panel.

```
Downloads\dilovod-0.5.1\      unpacked package (any name): its start.cmd copies it into program\
├─ start.cmd, start.ps1       wizard on the first run, control panel afterwards
├─ compose.yaml               the containers: db, api, web
├─ dilovod-relay.exe          keeps the visitor's address for the journal (ADR-0035)
├─ images\                    api, web, postgres as `docker save` files (linux/amd64)
├─ paths.md                   this file
└─ installers\                Docker Desktop and WSL, for a server without them (not copied)

D:\dilovod-data\              data folder (C:\dilovod-data if there is no local D:)
├─ program\                   the program: start.cmd, start.ps1, compose.yaml, dilovod.ico, images\
├─ .env                       made by the wizard: version, database password, server address, ports
├─ logs\setup.log             every error the wizard or the panel showed
├─ status\status.json         written by the panel: copies, free space («Адміністрування» → «Сервер»)
└─ backups\
   ├─ auto\                   before-<old>-to-<new>_<time>.dump before an update (5 kept);
   │                          daily-<time>\ Mon–Fri, the same content as a manual copy (7 kept)
   └─ manual\                 «Зробити копію зараз»: copy-<time>\ (db.dump, storage\, caddy-data\, .env), 5 kept
```

The wizard creates the data folder (step «Налаштування», «Змінити…» to pick another). It must be
on a local disk (Docker does not mount `\\server\share`). A folder named in `data.txt` that is gone
(disk unplugged) is **not** recreated: the script says so and offers the wizard.

| What | On Windows | Inside the container | Set in |
|---|---|---|---|
| Database | Docker volume `dilovod_db-data` | `/var/lib/postgresql/data` (db) | `compose.yaml` |
| Application log | Docker volume `dilovod_logs` | `/data/logs/dilovod.log` (api) | `compose.yaml` |
| HTTPS certificate authority | Docker volume `dilovod_caddy-data` | `/data` (web) | `compose.yaml` — keep it, or every PC must trust a new certificate |
| Settings | `<data>\.env` | environment variables | wizard; start.ps1 passes `--env-file` |
| Panel status | `<data>\status\status.json` | `/srv/status/status.json` (read-only) | `compose.yaml` (`STATUS_DIR`, set by start.ps1) |

**Documents themselves are never stored**: dilovod keeps only the records about them
(№, dates, розпис, результат, справа).

Left over from ProCheck, to be removed (30.12): `start.ps1` still has the `templates\` folder, the
«Завантажити шаблони з папки…» button and the templates check, and `compose.yaml` still mounts
`TEMPLATES_DIR`. dilovod has no templates; until they are removed, ignore what the wizard says
about them.

## On a developer's machine

| What | Where | Set in |
|---|---|---|
| Settings | `.env` in the repository root (git-ignored) | copy of `.env.example` |
| Database | the `postgres` service of `compose.yaml` in the root | `DATABASE_URL` in `.env` |
