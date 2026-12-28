# Terms

Domain terms stay in Ukrainian everywhere; never translate them in the UI, docs or prompts.
Rules live in `docs/domain.md` and `docs/contracts/`.

| Term | Meaning | In code |
| --- | --- | --- |
| Суперначальник | Top boss: registers incoming documents, sees everything | `Role.SUPERCHIEF` |
| Начальник | Department head | `Role.CHIEF` |
| Співробітник | Employee | `Role.USER` |
| Адміністратор | Everything the суперначальник may do, plus accounts, lists and the journal; never a виконавець | `Role.ADMIN` |
| Вхідний | Incoming document, registered by the суперначальник | `incoming` |
| Підготовлений | Document created by an employee, numbered `13/…` | `prepared` |
| Розпис | The list of people a document is addressed to; only the суперначальник makes it | `document_addressees` |
| Призначити виконавця | To name the one who does the work; usually the начальник does it, never called «розписати» | `assign` |
| Виконавець | The one person who does the work; may be a начальник («Виконаю сам») | `executor` |
| Начальник документа | The начальник from the розпис who took the document or named its виконавець; reviews and closes it; may be absent | `chief` |
| Строк відділу | Deadline the начальник gives, never later than the суперначальник's | `dept_deadline` |
| Стислий зміст | Short summary; a document cannot be completed without it | `summary` |
| Справа | Case file that documents are filed into | `case` |
