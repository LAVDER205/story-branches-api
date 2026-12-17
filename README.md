# Развилка API

Курсовая работа по DevOps, тема №31 «Конструктор историй с развилками». API сохраняет истории в SQLite. У истории есть стартовая сцена и переходы по выбору читателя. Сцена без выборов завершает историю.

- Docker-образ — `ghcr.io/lavder205/story-branches-api:latest`
- [Swagger UI](https://lavder205.github.io/story-branches-api/)
- [Интерфейс и редактор](https://lavder205.github.io/story-branches-web/)

## Запуск опубликованного образа

```bash
docker pull ghcr.io/lavder205/story-branches-api:latest
docker run --rm --name story-api -p 127.0.0.1:8080:8080 -v story-data:/data ghcr.io/lavder205/story-branches-api:latest
```

Проверьте [http://127.0.0.1:8080/health](http://127.0.0.1:8080/health) в браузере. Ожидается `{"status":"ok"}`. Подстановка `8081:8080` вместо `8080:8080` меняет внешний порт на 8081. База хранится в именованном томе `story-data`.

## Локальная разработка

Требуется Node.js 24. Приложение использует встроенные модули, поэтому устанавливать npm-пакеты не требуется.

```bash
npm test
npm start
```

Сборка образа из исходников и запуск локальной копии.

```bash
docker build -t story-branches-api:local .
docker run --rm --name story-local -p 127.0.0.1:8080:8080 -v story-local-data:/data story-branches-api:local
```

Конфигурация задаётся переменными `HOST`, `PORT`, `DATA_DIR`, `UI_ORIGIN`. По умолчанию локальный Node слушает `127.0.0.1:8080`, а внутри контейнера приложение слушает `0.0.0.0:8080`. Для CORS разрешены loopback-сайты и origin из `UI_ORIGIN`, по умолчанию `https://lavder205.github.io`. API рассчитан на локальное использование, для него не предусмотрены аккаунты.

## Методы API

| Метод | Путь | Результат |
| --- | --- | --- |
| GET | `/health` | Проверка HTTP и доступа к SQLite |
| GET | `/api/stories` | До 200 последних изменённых историй |
| POST | `/api/stories` | Создать историю |
| GET | `/api/stories/{id}` | Получить историю и её сцены |
| PUT | `/api/stories/{id}` | Полностью обновить содержимое истории |
| DELETE | `/api/stories/{id}` | Удалить историю |

Подробный контракт и пример тела запроса находятся в [OpenAPI](docs/openapi.json). В Swagger UI можно выполнить GET или POST на запущенном локальном API. Браузер может запросить разрешение на доступ к локальной сети для сайта документации.

## CI/CD

В Pull Request в `main` выполняются тесты и пробный запуск контейнера. После push в `main` успешное прохождение проверок открывает две публикации: папки `docs/` в GitHub Pages и Docker-образа в GHCR с тегами `latest` и SHA коммита. После первой публикации владелец выставляет пакету видимость Public.

ChatGPT - использовался при разработке, подготовке тестов, CI/CD и OpenAPI.
