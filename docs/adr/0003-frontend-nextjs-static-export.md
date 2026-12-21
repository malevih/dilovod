# ADR-0003: Фронтенд — Next.js у режимі static export

Дата: 2026-12-21 · Статус: **запропоновано** (чекає рішення Дмитра)

## Контекст
Внутрішній застосунок у закритій мережі, < 100 людей. SEO і SSR не потрібні. Ядро фронтенду
(логін, дзвоник, сесії) у ProCheck — React + Vite, Caddy роздає статику. Дмитро хоче спробувати
Next.js (корисно й для ринку).

## Варіанти

| | React + Vite | Next.js static export | Next.js сервер (Node) |
| --- | --- | --- | --- |
| Перенести ядро з ProCheck | копія як є | компоненти ті самі, роутинг — App Router | те саме + server components |
| Контейнери | Caddy | Caddy (без змін) | + Node-контейнер, Caddy проксіює |
| Динамічні сторінки `/documents/5` | так | **ні** — тільки `/documents?id=5` або модалка | так |
| Server components, server actions, middleware | — | ні | так |
| Навчання Next.js | ні | App Router, layouts, client components | повністю |

## Рішення (пропозиція)
**Next.js static export** (`output: 'export'`): вчимо App Router, а сервер лишається як у ProCheck —
Caddy роздає файли, вся логіка в FastAPI. Картка документа — модалка або `?id=`.

## Перегляд
Якщо знадобляться server components чи справжні динамічні маршрути — перейти на Next.js сервер
(standalone) окремим контейнером; код сторінок переживе перехід.
