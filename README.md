# dilovod

Облік вхідних і підготовлених документів установи: розпис, строки, виконання, долучення до справ.
Окремий застосунок (не модуль ProCheck), ядро — логін, ролі, аудит, сповіщення, панель установки —
береться з ProCheck (репозиторій `malevih/AI-audit`).

Система зберігає **лише реквізити** документа (номер, дата, гриф, звідки, стислий зміст, строки,
відмітки). Самих документів і їхнього змісту в ній немає.

## Де що

| Файл | Що там |
| --- | --- |
| `docs/domain.md` | Сутності, поля, правила — головний опис системи |
| `docs/screens.md` | Таблиці й вкладки: хто що бачить |
| `docs/architecture.md` | Моноліт, контейнери, шари, ключові рішення |
| `docs/adr/` | Рішення і чому так |
| `docs/questions.md` | Відкриті питання до фахівців і керівництва |
| `PLAN.md` | Що зроблено / що далі |

Схема процесу (Whiteboard): https://claude.ai/artifact/WtYATXjRjRrWttaeXNgUqB
Playbook і питання до фахівця (Docs): https://claude.ai/artifact/KnaoN4Cf5sDC1E7JktCkZy
Якщо вони розходяться з цим репозиторієм — правильний репозиторій.

## Розробка

```bash
cp .env.example .env        # змініть POSTGRES_PASSWORD
docker compose up -d        # PostgreSQL для розробки
uv sync --project backend
uv run --project backend pre-commit install

cd backend
uv run --env-file ../.env alembic upgrade head
uv run --env-file ../.env python -m dilovod create-user admin --admin
SECURE_COOKIES=false uv run --env-file ../.env uvicorn --factory dilovod.api.app:create_app --reload

cd ../frontend && npm ci && npm run dev    # http://localhost:5173, /api проксується
```

Перевірки (ті самі, що в CI): `TEST_DATABASE_URL=postgresql+psycopg://u:p@localhost/dilovod_test scripts/check.sh`.

Робота з гілками: `feat/…`, `fix/…`, `docs/…` → Pull Request → CI зелений → Squash and merge.
Коміт прямо в `main` блокує pre-commit (`no-commit-to-branch`).
