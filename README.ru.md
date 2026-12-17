# 📦 @goodandready/dsh-kanban

<div align="center">

<h3>Интерактивная Канбан-доска и диспетчер сессий агентов для DeepSeek Harness</h3>

<p align="center">
  <a href="https://www.npmjs.com/package/@goodandready/dsh-kanban"><img src="https://img.shields.io/npm/v/@goodandready/dsh-kanban.svg?style=for-the-badge&color=6366f1&labelColor=1e1b4b" alt="npm version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/GooDAnDReaDY/dsh-kanban.svg?style=for-the-badge&color=10b981&labelColor=064e3b" alt="license"></a>
  <a href="https://github.com/topics/dsh-plugin"><img src="https://img.shields.io/badge/DSH-Plugin-8b5cf6.svg?style=for-the-badge&labelColor=2e1065" alt="DSH Plugin"></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/Node-20%2B-f59e0b.svg?style=for-the-badge&labelColor=451a03" alt="Node version"></a>
</p>

<p align="center">
  <a href="https://goodandready.app/"><img src="https://img.shields.io/badge/Все_проекты_автора-goodandready.app-ff4500.svg?style=for-the-badge&logo=rocket&logoColor=white&labelColor=1a1a2e" alt="Все проекты автора"></a>
</p>

<p align="center">
  <a href="README.md"><b>🇬🇧 English</b></a> •
  <a href="README.ru.md"><b>🇷🇺 Русский</b></a> •
  <a href="README.zh.md"><b>🇨🇳 中文说明</b></a>
</p>

<table align="center">
  <tr>
    <td align="center">
      ⭐ <strong>Если вам нравится этот плагин, поставьте ему звезду на GitHub</strong> — это покажет мне, что плагин вам полезен, и будет мотивировать меня развивать его дальше.
      <br><br>
      🐛 <strong>Если вы нашли баг или хотите предложить новый функционал</strong>, создайте issue на GitHub на любом языке — я рассмотрю ваше предложение и реализую полезные идеи в одной из следующих версий плагина.
    </td>
  </tr>
</table>

</div>

---

## ⚡ Обзор и решаемая проблема

При ведении параллельной разработки силами нескольких автономных AI-агентов легко потерять контроль над статусом задач, проверкой пулл-реквестов (PR) и ветками в репозитории. Без наглядной доски разработчику приходится переключаться между десятками вкладок чата и вручную сверять тикеты в трекере.

**`@goodandready/dsh-kanban`** встраивает полноценную **Канбан-доску** прямо в Web UI DeepSeek Harness. Каждая карточка на доске связана со своей **выделенной сессией агента**. Перемещение карточки между колонками автоматически отправляет агенту целевую инструкцию (разработка, передача на ревью, деплой или очистка воркдеревьев), поддерживая непрерывную **двустороннюю синхронизацию с Gitea / Forgejo и GitHub**.

---

### Что нового в v0.2.52
- **Защита владения worktree и безопасный импорт**: обработчики diff, commits, discard, snapshot и rollback проверяют канонический путь, владельца репозитория и регистрацию worktree до любых Git-действий; импорт доски очищает небезопасные ветки, пути и не-HTTP ссылки задач.
- **Полный удалённый режим и усиленная защита**: remote-режим проксирует все маршруты `/dsh-kanban/*` (включая SSE), все пути запуска используют настроенный git runner и workspace registry, обновление из настроек принимает loopback-запросы DSH Desktop, а `remoteSudoUser` строго валидируется.
- **Исправления store, watchdog, запуска и UI**: поле `stalled` сохраняется в SQLite, watchdog проверяет все доски, batch возвращает ошибку выбора модели, проверка зависимостей действует при запуске агентов, валидируются колонки подзадач, карточка настроек получила `aria-expanded`, а ссылки задач используют allowlist http(s).
---

## 🏗️ Архитектура

```mermaid
graph LR
    subgraph UI ["Интерфейс DSH Web UI"]
        Board["Канбан-доска<br/>(Backlog, In Progress, Review, Deploy, Cleanup, Done)"]
        Intake["Форма создания задачи<br/>(Выбор модели и Worktree)"]
        HeaderChip["Чип в шапке чата<br/>(Счётчик активных задач)"]
    end

    subgraph Core ["Ядро dsh-kanban"]
        Dispatcher["Диспетчер сессий<br/>(Команды через agent.followup)"]
        Store["База SQLite задач<br/>(История переходов и связи)"]
        SyncEngine["Двусторонняя сверка<br/>(Issues, PR, Ветки, Webhooks)"]
    end

    subgraph Agents ["Сессии агентов"]
        Agent1["Агент: Задача #42<br/>(Кодинг в Worktree)"]
        Agent2["Агент: Задача #53<br/>(Ревью PR)"]
    end

    subgraph VCS ["Git Forge (Gitea / GitHub)"]
        GiteaIssues["Задачи и Вехи"]
        GiteaPRs["Пулл-реквесты и Ветки"]
        Webhook["Вебхук-приёмник (/dsh-kanban/webhook)"]
    end

    Board -->|Перенос карточки| Dispatcher
    Dispatcher -->|Инструкция по этапу| Agent1
    Dispatcher -->|Отмена при переносе в бэклог| Agent2
    Board <-->|CRUD операции| Store
    SyncEngine <-->|Опрос / Вебхуки| VCS
    SyncEngine -->|Сверка статусов| Store
    Store -->|Обновление интерфейса| Board
```

---

## ✨ Исчерпывающий разбор возможностей

### 1. Интерактивная Канбан-доска в Web UI

* **Режимы колонок**:
  * **Режим Project (6 колонок)**: `Backlog` ➔ `In Progress` ➔ `Review` ➔ `Deploy` ➔ `Cleanup` ➔ `Done`.
  * **Режим Simple (4 колонки)**: `Backlog` ➔ `In Progress` ➔ `Review` ➔ `Done`.
* **Drag-and-Drop управление этапами**: простое перетаскивание карточки мгновенно запускает соответствующий рабочий шаг.
* **Чип в шапке чата**: живой индикатор текущих задач с переходом на доску или сразу в чат задачи в 1 клик.
* **Информативные карточки**: отображение номера тикета (`#42`), выбранной LLM-модели, ветки Git, статуса PR и незакоммиченных правок.

---

### 2. Диспетчер команд и сессий агентов

Доска не просто отображает задачи, а напрямую управляет исполнением агентов:

| Колонка назначения | Действие диспетчера | Инструкция в чат задачи |
|:---|:---|:---|
| **`Backlog`** | 🛑 **Остановка хода** | `agent.cancel({ kind: 'user' })` — прерывает работу агента без потери контекста |
| **`In Progress`** | ⚡ **Запуск разработки** | *«Начни или продолжи реализацию этой задачи по стандартному воркфлоу.»* |
| **`Review`** | 🔍 **Запрос проверки** | *«Доведи работу до ревью: сними с PR пометку черновика и запроси проверку.»* |
| **`Deploy`** | 🚀 **Деплой и слияние** | *«Влей pull request и выкати. Перенос в Deploy — это явное согласие на выкатку.»* |
| **`Cleanup`** | 🧹 **Очистка окружения** | *«Прибери за задачей: удали ветку в Gitea, worktree и локальную ветку, запиши итог.»* |
| **`Done`** | 🔒 **Только человек / факт** | Автоматически закрывается по факту закрытия issue в Gitea |

---

### 3. Непрерывная 2-сторонняя синхронизация с Gitea / Forgejo

* **Двусторонняя сверка**: фоновый опрос и вебхуки (`/dsh-kanban/webhook`) синхронизируют заголовки, метки, PR и закрытие тикетов.
* **Разрешение конфликтов**: алгоритм с учётом таймстемпов предотвращает перезапись изменений при одновременных правках на сервере и доске.
* **Автосоздание задач**: новая карточка на доске может автоматически создавать задачу и ветку воркдерева в репозитории.

---

### 4. Инструменты агента и безопасность

| Инструмент | Категория | Назначение | Контроль безопасности |
|:---|:---|:---|:---|
| `board_move` | Доска | Перемещение карточки на следующий этап | ⚠️ Перевод в `done` агенту запрещён (закрывается только по факту) |
| `board_plan` | Доска | Сохранение структурированного плана реализации на карточку | - |

---

## 📦 Установка

Установка через консольный клиент DeepSeek Harness:

```bash
dsh plugin --profile web add @goodandready/dsh-kanban
```

Перезапустите Web UI DSH и обновите вкладку в браузере с очисткой кэша (`Ctrl+F5` или `Cmd+Shift+R`).

---

## ⚙️ Конфигурация

Откройте **Настройки -> Плагины -> Kanban**:

```yaml
# config.yaml
dsh-kanban:
  gitProvider: "auto"
  giteaUrl: "https://gitea.yourcompany.com"
  giteaTokenRef: "GITEA_TOKEN"
  giteaOwner: "my-team"
  watchRepos: ""
  syncIntervalSec: 30
  webhookSecretRef: ""
```

### Таблица параметров конфигурации

| Параметр | Тип | По умолчанию | Описание |
|:---|:---|:---|:---|
| `gitProvider` | `string` | `"auto"` | Активный Git-провайдер: `"auto"` (по доступным ключам), `"gitea"` или `"github"` |
| `githubTokenRef` | `string` | `""` | Имя DSH Credential с токеном доступа GitHub PAT / App |
| `githubOwner` | `string` | `""` | Организация или логин владельца репозитория GitHub |
| `githubWebhookSecretRef` | `string` | `""` | Имя DSH Credential с секретом вебхука GitHub |
| `giteaUrl` | `string` | `""` | URL инстанса Gitea/Forgejo для синхронизации задач |
| `giteaTokenRef` | `string` | `"GITEA_TOKEN"` | Имя DSH Credential с токеном доступа к Gitea API |
| `giteaOwner` | `string` | `""` | Организация или логин владельца репозитория |
| `watchRepos` | `string` | `""` | Список отслеживаемых репозиториев через запятую (например `"owner/repo1, owner/repo2"`), пусто — все |
| `syncIntervalSec` | `number` | `30` | Интервал фоновой периодической сверки (сек) |
| `webhookSecretRef` | `string` | `""` | Имя DSH Credential с секретным ключом для проверки вебхуков Gitea |

---

## 🧪 Тестирование и верификация

Запуск полного набора из более чем 875 юнит- и интеграционных тестов:

```bash
npm test
```

---

## 📄 Лицензия

MIT © [GooDAnDReaDY](https://github.com/GooDAnDReaDY)
